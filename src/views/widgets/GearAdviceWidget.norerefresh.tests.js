/**
 * GearAdviceWidget.norerefresh.tests.js — the Pack advice card must not blink on update.
 * ================================================================================
 *
 * The sibling suite (`GearWeightWidget.norerefresh.tests.js`) explains why this
 * needs a REAL DOM: the blink is not in the markup, it is that the markup was
 * ASSIGNED AGAIN, and a string comparison cannot see that.
 *
 * This card is the panel's third side surface, and it is repainted by
 * GearPackWidget's companion refresh on every checklist tick, weight edit, mode
 * switch and every click inside the modal's main column. Two contracts are
 * measured here, and neither is visible to a source regex:
 *
 *   1. SAME RENDER → the dock is not written at all (the rendered body string is
 *      the card's signature, so this is exact rather than a hand-kept summary).
 *   2. SAME CARD → only the BODY's contents and the head's mode caption move. The
 *      `.gc-card` node — the one carrying the sheen sweep, the hover lift and the
 *      user's collapsed state — survives, and the toggle keeps ONE binding.
 *
 * Run:  node src/views/widgets/GearAdviceWidget.norerefresh.tests.js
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
const adviceSrc = readSrc(path.join(WIDGET_DIR, 'GearAdviceWidget.mjs'));
const coreSrc = readSrc(path.join(WIDGET_DIR, 'GearPackCore.mjs'));
const i18nBridgeSrc = readSrc(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'i18n-bridge.mjs'));
// The card reads the MEAL PLAN through this service (the model asks whether the
// Hydration & Nutrition planner holds anything for the trip). `stripEsm` blanks
// the advice file's import, so the service has to be loaded into the sandbox the
// way the browser's module graph loads it — otherwise the model's `meals` is
// always null here and the suite would be measuring a permanently unknown plan.
const mealBriefSrc = readSrc(path.join(WIDGET_DIR, '..', '..', 'services', 'MealPlanBrief.mjs'));
const cardToggleSrc = readSrc(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'card-toggle.mjs'));
// The card names a swap's ACTIVITY through the one owner of the four canonical
// labels and their dict keys (`route.activity.*`). `stripEsm` blanks that import,
// so the helper is loaded here too — otherwise a swap-risk sentence would throw
// and the warning could never be measured.
const routeHelpersSrc = readSrc(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'));
// The card formats weights through GearPackCore’s `_fmtWt`, which asks the
// shared gear engine (`window.GearKit`). Without it every weight renders as the
// honest "--" fallback, and a suite that changed a weight would be measuring
// nothing at all — the classic green assertion that proves nothing.
const taxonomySrc = readSrc(path.join(WIDGET_DIR, '..', '..', 'services', 'GearTaxonomy.mjs'));
const gearKitSrc = readSrc(path.join(WIDGET_DIR, '..', '..', 'services', 'GearKit.mjs'));

// ─── the minimal DOM (same shape as the weight card's suite) ──────────────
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
      if (rest.trim()) return false;
      return ok;
    });
  }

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

/** A slot/dock with a COUNTED innerHTML setter. */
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

/** Count the writes made to an ALREADY-EXISTING node (the card's body). */
function countWrites(el) {
  const desc = Object.getOwnPropertyDescriptor(el, 'innerHTML');
  el._writes = 0;
  Object.defineProperty(el, 'innerHTML', {
    get() { return desc.get.call(el); },
    set(v) { el._writes++; desc.set.call(el, v); },
    configurable: true,
  });
  return el;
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
  try { vm.runInContext(stripEsm(gearKitSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(routeHelpersSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(i18nBridgeSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(mealBriefSrc), sb); } catch (e) { /* best-effort */ }
  vm.runInContext(stripEsm(adviceSrc), sb);
  return { sb, storage };
}

// An EMPTY pack, so the card renders its starters/empty state rather than the
// weather-driven delta — this suite is about repaint behaviour, not the engine's
// comparison (which the engine's own suite owns).
// A manual pack is the fixture baseline: the PRODUCT default is recommended, so
// a card whose caption/list is under test states the mode it is describing.
const EMPTY_PACK = { storage: { td_gear_checklist: '{}', td_gear_pack_strategy: 'manual' } };
const STARTERS_A = [
  { name: 'Merino Base Layer', cat: 'Clothing', wt: 220, must: true, rec: false },
  { name: 'Rain Shell', cat: 'Clothing', wt: 320, must: true, rec: false },
  { name: 'Beanie', cat: 'Accessories', wt: 60, must: false, rec: true }
];
const STARTERS_B = [
  { name: 'Merino Base Layer', cat: 'Clothing', wt: 260, must: true, rec: false },
  { name: 'Rain Shell', cat: 'Clothing', wt: 320, must: true, rec: false },
  { name: 'Beanie', cat: 'Accessories', wt: 60, must: false, rec: true }
];

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('pressing "Replace my checklist" writes through the pack-relative swap', (t) => {
    // User report: "the replace button doesn't work". The card's rows are the
    // engine's mode-to-mode TRADE — catalog entries the other mode offers and
    // this one does not — and the writer sent exactly those names to the
    // checklist. A trade names CATALOG rows; a checklist holds YOUR rows, so
    // whenever the pack did not carry the catalog spelling, every remove and
    // every add was a no-op and the press changed nothing, under a card that
    // said "This replaces your checklist — 1 item would be dropped".
    //
    // The write now asks the owner for the same trade in the pack's own rows
    // (`delta.swap`) and applies THAT, and it reports what it actually did — a
    // destructive write that says nothing is how a broken control looks
    // identical to a working one.
    const storage = {
      td_gear_checklist: JSON.stringify({ 'Rain Shell': true, 'Tent 2P': true }),
      td_gear_closet: JSON.stringify([
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Tent 2P', category: 'Shelter', weight: 1800 },
      ]),
      td_gear_pack_strategy: 'ultralight',
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', nights: 2, durationDays: 2, activity: 'Hike' }),
    };
    const dom = createDom();
    const toasts = [];
    const { sb } = buildSandbox(dom, { storage });
    sb.window.globalShowToast = (a, b) => toasts.push([a, b]);
    if (sb.window.ApiResults) {
      sb.window.ApiResults.set({ origin: 'Sierra', activity: 'Hike', current: { temp: 18, rain: 15, wind: 10 },
        daily: [{ hi: 20, lo: 10, rain: 15, wind: 10 }] });
    }
    const delta = sb._strategyModeDelta('ultralight');
    t.assert(!!delta && !!delta.swap, 'the owner answers the trade in this pack\'s rows');
    const model = { mode: 'ultralight', delta, needsForecast: false,
      progress: { packed: 2, total: 2, pct: 100 }, starters: [], canUndo: false, canSwitchMode: true };
    const before = storage.td_gear_checklist;
    const changed = sb.applyGearPackAdvice(model);
    const after = JSON.parse(storage.td_gear_checklist);
    t.assert(changed === true && storage.td_gear_checklist !== before,
      'THE REPORT: the press CHANGES the pack (got ' + changed + ', ' + before + ' -> ' + storage.td_gear_checklist + ')');
    // Whatever it dropped, it dropped a row the mode's own trade vacated (the
    // core suite pins that pairing) — and it did not empty the list on the way.
    t.assert(Object.keys(after).length >= 1,
      'and it did not empty the list on the way (now ' + JSON.stringify(Object.keys(after)) + ')');
    t.assert(toasts.length === 1 && /Checklist replaced|reemplazada|replaced/i.test(String(toasts[0][0])),
      'the write REPORTS what it did (got ' + JSON.stringify(toasts) + ')');
    t.assert(sb._hasPackPreApply() === true,
      'and the pre-apply snapshot still precedes it, so the pack owns a restore point');

    // The no-op case is reported, not silently repainted: a pack that already
    // matches this mode has nothing to replace, and a button that says nothing
    // there is the same dead control in a different costume.
    // A delta whose TRADE is real but whose swap is empty: the catalog offers a
    // trade this pack already satisfies. `identical` is computed from the trade,
    // so the card still offers the button here — and the press has to say so.
    const emptyDelta = { dropped: [{ name: 'Packable Windbreaker', cat: 'Clothing', wt: 180 }],
      added: [], swap: { dropped: [], added: [] }, identical: false };
    toasts.length = 0;
    const noop = sb.applyGearPackAdvice({ mode: 'ultralight', delta: emptyDelta, progress: {}, starters: [] });
    t.assert(noop === false && toasts.length === 1 && /Nothing to change|Nada que cambiar/i.test(String(toasts[0][0])),
      'nothing to replace is stated in words (got ' + JSON.stringify(toasts) + ')');
  });

  // User request: a recommended starter that is not in the closet "is fine. but
  // we need to have the not in closet badge. also when we add it to the gear
  // checklist (+) button we should say so". Two statements, one fact: the row
  // must declare it, and the write must announce what it created.
  await tester.group('an unowned starter row says NOT IN CLOSET and its add warns', (t) => {
    const owned = { name: 'Rain Shell', cat: 'Clothing', wt: 320, must: true, rec: false };
    const unowned = {
      name: 'Merino Wool Hiking Socks', cat: 'Clothing', wt: 80,
      must: true, rec: true, notInCloset: true
    };
    const storage = {
      td_gear_checklist: '{}',
      td_gear_closet: JSON.stringify([{ name: 'Rain Shell', category: 'Clothing', weight: 320 }]),
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', durationHours: 6, activity: 'hike' }),
    };
    const dom = createDom();
    const toasts = [];
    const { sb } = buildSandbox(dom, { storage });
    sb.window.globalShowToast = (a, b) => toasts.push([a, b]);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: [owned, unowned] });
    const html = dock.innerHTML;

    // 1. The badge, in the checklist's own purple identity — exactly ONE of the
    //    two rows is unowned, so a badge on both would be the false claim.
    t.assert(html.indexOf('gp-badge gp-badge-missing gp-badge-ico') !== -1,
      'the unowned row wears the checklist NOT IN CLOSET badge');
    t.assert(html.indexOf('aria-label="NOT IN CLOSET"') !== -1,
      'the compact badge carries its accessible name');
    t.assert(html.indexOf('Not in your gear closet') !== -1,
      'and its tooltip explains what adding it creates');
    t.assert((html.match(/gp-badge-missing/g) || []).length === 1,
      'the owned row is not badged (got '
        + (html.match(/gp-badge-missing/g) || []).length + ')');

    // 2. The (+) press that creates the not-in-closet checklist row SAYS so, in
    //    the warning vocabulary the pack's own ghost add uses.
    function addButton(name) {
      const btns = dock.querySelectorAll('.gpa-item-add') || [];
      for (let i = 0; i < btns.length; i++) {
        const lbl = String((btns[i].getAttribute && (btns[i].getAttribute('aria-label') || btns[i].getAttribute('title'))) || '');
        if (lbl.indexOf(name) !== -1) return btns[i];
      }
      return null;
    }
    const socksBtn = addButton('Merino Wool Hiking Socks');
    t.assert(!!socksBtn, 'the unowned row carries its one press');
    socksBtn.dispatch('click');
    t.assert(/Merino Wool Hiking Socks/.test(String(storage.td_gear_checklist || '')),
      'the press writes the row (got ' + storage.td_gear_checklist + ')');
    t.assert(toasts.length === 1, 'and it says something (got ' + toasts.length + ' toasts)');
    t.assert(toasts[0] && toasts[0][1] && toasts[0][1].variant === 'warn',
      'in the warning variant, not the success one (got ' + JSON.stringify(toasts[0]) + ')');
    t.assert(/not in your closet/i.test(String(toasts[0] && toasts[0][0] || '')),
      'whose title states the closet fact (got ' + JSON.stringify(toasts[0] && toasts[0][0]) + ')');
    t.assert(/Merino Wool Hiking Socks/.test(String(toasts[0] && toasts[0][1] && toasts[0][1].message || '')),
      'and names the placeholder it created');

    // 3. A row that IS in the closet writes without that warning — the notice
    //    means something only if it is not printed for every add.
    const shellBtn = addButton('Rain Shell');
    t.assert(!!shellBtn, 'the owned row still has its press');
    shellBtn.dispatch('click');
    t.assert(toasts.length === 1,
      'an owned add adds no not-in-closet warning (got ' + JSON.stringify(toasts) + ')');
  });

  await tester.group('the first paint builds the card into the dock', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    const ok = sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    t.assert(ok === true, 'the mount reports success');
    t.assert(dock._writes === 1, 'exactly one markup write (got ' + dock._writes + ')');
    t.assert(!!dock.querySelector('[data-gp-advice-card]'), 'the card is in the dock');
    t.assert(!!dock.querySelector('.gpa-body'), 'the card carries a body');
    // NO caption in manual (user request: "remove <span class=\"gpa-mode\">Showing
    // Your pack</span>. it is not needed here"). The strategy chip beside this
    // card already names the list as the user's own, so the caption restated the
    // control they had just pressed. The head keeps its title and its toggle.
    t.assert(!dock.querySelector('.gpa-mode'),
      'manual renders NO mode caption \u2014 and no empty span where one used to be');
    t.assert(!!dock.querySelector('.gpa-title'), 'the head keeps its title');
    // …while an AUTO mode still says which list is on screen: there the caption
    // names a list the user did not choose item by item.
    const recDom = createDom();
    const rec = buildSandbox(recDom, {
      storage: { td_gear_checklist: '{}', td_gear_pack_strategy: 'recommended' },
    });
    const recDock = buildRealSlot(recDom);
    rec.sb.mountGearPackAdvice(recDock, { starters: STARTERS_A });
    const recCap = recDock.querySelector('.gpa-mode');
    t.assert(!!recCap && recCap.textContent.indexOf('Recommendations') !== -1,
      'a recommended pack still captions itself (got "'
        + (recCap ? recCap.textContent : 'no caption') + '")');
    t.assert(dock.querySelectorAll('[data-gpa-starter]').length === 2,
      'the two starter categories are offered (got ' + dock.querySelectorAll('[data-gpa-starter]').length + ')');
  });

  await tester.group('tier 1 — an update that changes NOTHING writes not one node', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });

    const card1 = dock.querySelector('[data-gp-advice-card]');
    const body1 = dock.querySelector('.gpa-body');
    const dockWrites = dock._writes;
    countWrites(body1);

    // The realistic repeat: the modal's own refresh fires on a click anywhere in
    // the checklist column, and the companion refresh runs on every list change
    // — most of which do not move this card at all.
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });

    t.assert(dock._writes === dockWrites,
      'repeat updates write no markup on the dock (writes: ' + dockWrites + ' → ' + dock._writes + ')');
    t.assert(body1._writes === 0,
      'and none on the body (writes: ' + body1._writes + ')');
    t.assert(dock.querySelector('[data-gp-advice-card]') === card1,
      'the .gc-card node SURVIVES — its sheen sweep never restarts');
    t.assert(dock.querySelector('.gpa-body') === body1, 'and the body is the same object');
  });

  await tester.group('tier 2 — a changed body keeps the CARD, replaces only its contents', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });

    const card1 = dock.querySelector('[data-gp-advice-card]');
    const body1 = countWrites(dock.querySelector('.gpa-body'));
    const dockWrites = dock._writes;
    const toggle1 = dock.querySelector('.br-card-toggle');
    t.assert(!!toggle1, 'precondition: the head carries the shared collapse switch');
    t.assert(dock.innerHTML.indexOf('220 g') !== -1, 'precondition: the first render states the 220 g base layer');

    // The host hands a different starter set: one item’s weight moved. The card’s
    // shape is identical, so only the body’s contents may be re-rendered.
    sb.mountGearPackAdvice(dock, { starters: STARTERS_B });

    t.assert(dock._writes === dockWrites,
      'the DOCK is not written again (writes: ' + dockWrites + ' → ' + dock._writes + ')');
    t.assert(body1._writes === 1,
      'only the body is re-rendered (writes: ' + body1._writes + ')');
    t.assert(dock.querySelector('[data-gp-advice-card]') === card1,
      'the card node survives the update — this is the blink the user reported');
    t.assert(dock.querySelector('.gpa-body') === body1, 'and so does the body node (its contents changed, not its identity)');
    t.assert(dock.querySelector('.br-card-toggle') === toggle1,
      'the collapse switch is the same node, so its single binding is intact');
    t.assert(toggle1.listenerCount('click') === 1,
      'and it carries exactly ONE click listener (got ' + toggle1.listenerCount('click') + ')');
    t.assert(body1.innerHTML.indexOf('260 g') !== -1,
      'the new weight is painted into the surviving body (got a body still saying 220 g)');
    t.assert(body1.innerHTML.indexOf('220 g') === -1,
      'and the old figure is gone rather than stacked beside it');
  });

  await tester.group('tier 2 — the mode caption is patched, not rebuilt', (t) => {
    const dom = createDom();
    const { sb, storage } = buildSandbox(dom, {
      storage: { td_gear_checklist: '{}', td_gear_pack_strategy: 'recommended' },
    });
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    const card1 = dock.querySelector('[data-gp-advice-card]');
    const mode1 = dock.querySelector('.gpa-mode');
    const dockWrites = dock._writes;

    // The mode is the engine’s (`td_gear_pack_strategy` owns it, through the
    // strategy chip). Caption → caption: both modes state one, so the HEAD is
    // unchanged and only its text is patched.
    storage.td_gear_pack_strategy = 'ultralight';
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });

    t.assert(dock._writes === dockWrites, 'a mode change does not rewrite the dock');
    t.assert(dock.querySelector('[data-gp-advice-card]') === card1, 'the card survives');
    t.assert(dock.querySelector('.gpa-mode') === mode1, 'the caption node survives');
    t.assert(mode1.textContent.indexOf('Ultralight') !== -1,
      'and states the new mode, as a NOUN rather than the popover\u2019s choice label (got "'
      + mode1.textContent + '")');

    // The ONE head change there is: manual states no caption, so entering it
    // (or leaving it) changes the card’s own head. That is a rebuild by design \u2014
    // the alternative is an empty caption slot in the header.
    storage.td_gear_pack_strategy = 'manual';
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    t.assert(dock._writes === dockWrites + 1,
      'entering manual rebuilds the head (writes: ' + dockWrites + ' → ' + dock._writes + ')');
    t.assert(!dock.querySelector('.gpa-mode'), 'and the caption is gone from the header');
    t.assert(dock._writes === dockWrites + 1 && dock.querySelector('.gpa-body') !== null,
      'the card is still whole \u2014 a new head, not a half-written dock');
  });

  await tester.group('unmount empties the dock and drops the memo', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    sb.unmountGearPackAdvice(dock);
    t.assert(dock.innerHTML === '', 'the dock is emptied');
    const writesAfterUnmount = dock._writes;
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    t.assert(dock._writes === writesAfterUnmount + 1,
      'a remount into an emptied dock paints (writes: ' + writesAfterUnmount + ' → ' + dock._writes + ')');
    t.assert(!!dock.querySelector('[data-gp-advice-card]'), 'and the card is back');
  });

  await tester.group('a stub dock never takes the cheap paths (the guard asks the DOM)', (t) => {
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A });
    const writesAfterFirst = dock._writes;

    // A dock whose card answers querySelector with something unpatchable. The
    // memo must not be allowed to skip the only render this dock can get.
    const realQs = dock.querySelector.bind(dock);
    dock.querySelector = (sel) => (sel === '[data-gp-advice-card]' ? { querySelector: () => null } : realQs(sel));
    sb.mountGearPackAdvice(dock, { starters: STARTERS_B });
    t.assert(dock._writes === writesAfterFirst + 1,
      'an unpatchable card is rebuilt rather than skipped (writes: ' + writesAfterFirst + ' → ' + dock._writes + ')');
  });

  await tester.group('a pack with no forecast never captions a mode it cannot answer', (t) => {
    // User report: "gear checklist, when using show recommendations or
    // ultralight. we are missing the recommendations badge in the rows we used to
    // have". The rows really are missing, and the reason is the pack's ONE gate:
    // with no weather plugin (or no API key) `currentStrategy` is forced to
    // `manual`, so neither auto list runs and no row is badged. The card's own
    // defect was the other half — it captioned the STORED strategy, so it read
    // "Showing Show Recommendations" over a list holding no recommendation rows
    // \u2014 the stored strategy, and, in that string, the popover\u2019s own verb
    // at all, and offered a shortcut that could not change anything.
    //
    // A PACKED pack on a COLD trip with the strategy stored as `recommended`: the
    // delta branch is the one that would otherwise render, so the assertions
    // below are about that branch being replaced rather than merely missing.
    const PACKED = {
      storage: {
        td_gear_pack_strategy: 'recommended',
        td_gear_checklist: JSON.stringify({ Tent: true, Quilt: true }),
        td_gear_used_state: JSON.stringify({ Tent: true, Quilt: true }),
        td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 })
      }
    };
    const dom = createDom();
    const { sb } = buildSandbox(dom, PACKED);
    const dock = buildRealSlot(dom);

    // The model answers the mode the pack is REALLY running, folds the gate into
    // `mode`, and refuses both the comparison and the shortcut.
    const gated = sb.gearPackAdviceModel({ needsForecast: true });
    t.assert(gated.needsForecast === true, 'the model carries the gate');
    t.assert(gated.mode === 'manual',
      'and answers the mode the pack is really running, not the stored one (got "' + gated.mode + '")');
    t.assert(gated.delta === null,
      'with no comparison to render: neither auto list is the list on screen');
    t.assert(gated.canSwitchMode === false, 'and no shortcut to a mode that cannot be entered');
    const withWriter = sb.gearPackAdviceModel({ needsForecast: true, onSetMode: () => {} });
    t.assert(withWriter.canSwitchMode === false,
      'a host that hands over a writer cannot re-enable the shortcut while the gate stands');

    sb.mountGearPackAdvice(dock, { needsForecast: true, onSetMode: () => {} });
    const html = dock.innerHTML;
    t.assert(!!dock.querySelector('[data-gp-advice-card]'),
      'the card still renders — a gate is not a teardown');
    t.assert(dock.querySelector('.gpa-mode').textContent.indexOf('Needs a forecast') !== -1,
      'the caption states the missing forecast (got "' + dock.querySelector('.gpa-mode').textContent + '")');
    t.assert(html.indexOf('Show Recommendations') === -1 &&
      html.indexOf('Showing Recommendations') === -1,
      'and it does NOT name the mode the pack is not running \u2014 in EITHER of the mode\u2019s '
      + 'dictionary forms');
    t.assert(html.indexOf('gpa-headline') === -1 && html.indexOf('Switching to Ultralight') === -1,
      'no mode comparison is offered at all');
    t.assert(dock.querySelector('[data-gpa-mode]') === null,
      'and no shortcut that could not change the list');
    t.assert(html.indexOf('Add a weather key') !== -1,
      'the body says what is missing and how to get it');

    // The falsifier: the SAME storage, without the gate, captions the mode and
    // renders the comparison. So the flag — not the storage, and not the
    // presence of a writer — is what decides.
    sb.mountGearPackAdvice(dock, { needsForecast: false, onSetMode: () => {} });
    t.assert(dock.querySelector('.gpa-mode').textContent.indexOf('Recommendations') !== -1,
      'ungated, the same storage captions the mode it answers (got "' + dock.querySelector('.gpa-mode').textContent + '")');
    t.assert(dock.querySelector('.gpa-mode').textContent.indexOf('Needs a forecast') === -1,
      'and the gate line is gone from the caption');
    // The body is read from its OWN node, not the dock's `innerHTML` string: the
    // in-place path rewrites the body, so a snapshot of the dock would still be
    // the gated markup and this assertion would prove nothing.
    const openBody = dock.querySelector('.gpa-body').innerHTML;
    t.assert(openBody.indexOf('Add a weather key') === -1,
      'ungated, the gate copy is gone from the body too');
    t.assert(sb.gearPackAdviceModel({}).delta !== null,
      'ungated, the model carries the comparison again (the gate is the only thing that nulled it)');
  });

  await tester.group('a gated pack that is EMPTY shows no starter categories', (t) => {
    // User request 2026-11-12: "if need a forecast don't show all those
    // recommendations". The starters used to survive the gate on the grounds
    // that "what this trip is missing" needs no forecast — but it does: every
    // chip, row and weight is a claim the engine derived FROM a forecast. With
    // the gate closed the card names the gate and prints neither list.
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: STARTERS_A, needsForecast: true });
    t.assert(dock.querySelectorAll('[data-gpa-starter]').length === 0,
      'the starter chips do not survive the gate (got ' + dock.querySelectorAll('[data-gpa-starter]').length + ')');
    t.assert(dock.querySelector('.gpa-mode').textContent.indexOf('Needs a forecast') !== -1,
      'the caption states why no list is promised');
    // Read the DOCK's markup, not `.gpa-body.innerHTML`: this mock hands the
    // body node back empty, and an assertion against "" would pass or fail for
    // the mock's sake instead of the card's.
    const gatedBody = dock.innerHTML;
    t.assert(gatedBody.indexOf('Add a weather key') !== -1 && gatedBody.indexOf('Add these') === -1,
      'and the body names the gate instead of offering an add-all write');
    t.assert(dock.innerHTML.indexOf('this card will suggest swaps') === -1,
      'the promising empty copy is replaced rather than promised');
  });

  await tester.group('a row says WHY it is on the list, ranked, in ALL THREE its parts', (t) => {
    // User request: "show other recommendations that are not already in the
    // checklist … or maybe show some optional elements for safety reasons, or
    // maybe just show what extra recommendations were added to the checklist due
    // to weather triggers i.e. we added a rain shell because the rainy
    // probability during the trip was 48%".
    //
    // These rows are the HOST's shape (`{name, cat, wt, must, rec, why,
    // trigger}`) mounted through the real `mountGearPackAdvice`, so this is the
    // only place that exercises `_groupStarters` CARRYING the two new fields —
    // a grouped model handed straight to the renderer skips that step.
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    const rows = [
      { name: 'Sun Cap', cat: 'Accessories', wt: 40, must: false, rec: true,
        why: 'Overnight Precaution · One warm layer for the cool evening' },
      { name: 'Mobile Phone', cat: 'Essentials', wt: 220, must: false, rec: false,
        why: 'Essentials Required · Phone for this route' },
      { name: 'Rain Shell', cat: 'Clothing', wt: 320, must: true, rec: false,
        why: 'Weather Precaution · Rain chance 48% protection', trigger: 'weather' },
      { name: 'Merino Base Layer', cat: 'Clothing', wt: 220, must: true, rec: false,
        why: 'Required · You need to wear this' }
    ];
    sb.mountGearPackAdvice(dock, { starters: rows });
    t.assert(dock.querySelectorAll('[data-gpa-starter]').length === 3,
      'three categories are offered (got ' + dock.querySelectorAll('[data-gpa-starter]').length + ')');

    const cats = () => [].slice.call(dock.querySelectorAll('[data-gpa-starter]'));
    const names = () => [].slice.call(dock.querySelectorAll('.gpa-item-name')).map((e) => e.textContent);
    const chipFor = (cat) => cats().filter((c) => c.textContent.indexOf(cat) !== -1)[0];

    // The default selection is the LARGEST category, so Clothing (2 rows) is open
    // and its rows must arrive RANKED — the forecast-required one FIRST.
    t.assert(names().join('|') === 'Rain Shell|Merino Base Layer',
      'the open category lists its rows ranked, required-and-forecast first (got ' + names().join('|') + ')');

    const why = () => [].slice.call(dock.querySelectorAll('.gpa-item-why')).map((e) => e.textContent);
    t.assert(why().length === 2 && why()[0].indexOf('Rain chance 48%') !== -1,
      'every row states the engine\u2019s OWN reason, and the forecast row quotes the measured rain chance');
    t.assert(why().length === 2 && why()[1].indexOf('You need to wear this') !== -1,
      'the second row carries its own, different sentence — one sentence is not copied down the list');
    t.assert(why().every((w) => w.indexOf(' · ') === -1 && w.indexOf('Weather Precaution') === -1),
      'the tier word is the BADGE now, not the first half of the sentence beside it (no duplication)');
    const rowMarkup = (dock.innerHTML.match(/<li class="gpa-item">[\s\S]*?<\/li>/) || [''])[0];
    // The WORD is gone: the mark is the checklist's own \u2728 badge (user
    // request: "the badge recommended could be just ... \u2728 ... and place it to
    // the right of the item name as we do in the gear checklist items").
    const recBadges = () => [].slice.call(dock.querySelectorAll('.gp-badge-rec'));
    t.assert(rowMarkup.indexOf('gpa-item-name-line') !== -1 && rowMarkup.indexOf('gp-badge-rec') === -1,
      'the name line holds the name alone for a REQUIRED row — requirement is not a recommendation');
    t.assert(recBadges().length === 0,
      'so no recommendation badge is printed on this category at all (got ' + recBadges().length + ')');
    t.assert(dock.querySelectorAll('.gpa-item-tag').length === 0,
      'and no RECOMMENDED word tag survives anywhere');

    const fc = dock.querySelectorAll('.gpa-item-fc');
    t.assert(fc.length === 1 && fc[0].textContent === 'Forecast',
      'and ONLY the forecast-added row carries the Forecast mark (got ' + fc.length + ')');

    // The OPTIONAL extra, which the user asked to be able to see for what it is.
    chipFor('Accessories').dispatch('click');
    t.assert(names().join('|') === 'Sun Cap',
      'the optional category opens on its own row (got ' + names().join('|') + ')');
    // The mark itself, on the one recommended row: the checklist's badge, AFTER
    // the name, with the pair's own accessible name.
    const accBadges = [].slice.call(dock.querySelectorAll('.gp-badge-rec'));
    t.assert(accBadges.length === 1 &&
      accBadges[0].textContent.trim() === '\u2728' &&
      (accBadges[0].getAttribute('aria-label') || '').length > 0,
      'the recommended row carries the \u2728 badge with an accessible name (got '
        + accBadges.length + ')');
    // The ORDER inside the line is a renderer fact, pinned at its source; the
    // rendered position of the mark is measured in the browser
    // (`.freebuff/gpa-starter-row.cjs`: name right 571, badge left 576).
    // Searched FROM the name line, so the explanatory comment above it (which
    // quotes the badge markup) cannot decide the order.
    const lineAt = adviceSrc.indexOf('<span class="gpa-item-name-line">');
    const markAt = lineAt === -1 ? -1 : adviceSrc.indexOf('<span class="gp-badge gp-badge-rec', lineAt);
    t.assert(lineAt !== -1 && markAt > lineAt,
      'the renderer prints the name line first and the mark after it, like the checklist rows');
    t.assert(dock.querySelectorAll('.gpa-item-tag').length === 0,
      'with no OPTIONAL or RECOMMENDED word beside it');
    t.assert(dock.querySelector('.gpa-item-why').textContent.indexOf('One warm layer') === 0,
      'and the optional row\u2019s own sentence stands alone, without its tier prefix');
    t.assert(dock.querySelectorAll('.gpa-item-fc').length === 0,
      'and a row the weather did not add carries no forecast mark');

    // An UNTIERED row still explains itself, and is given no invented severity.
    chipFor('Essentials').dispatch('click');
    t.assert(names().join('|') === 'Mobile Phone' && dock.querySelectorAll('.gpa-item-tag').length === 0,
      'an untiered row keeps its reason and gets no badge the engine never specified');
    const lastWhy = dock.querySelector('.gpa-item-why');
    t.assert(!!lastWhy && lastWhy.textContent.indexOf('Phone for this route') !== -1,
      '…and it still says why it is there');
  });

  await tester.group('a recommended row is listed LAST, even when it is also required', (t) => {
    // User report: "shows recommended on top of the list instead of the bottom".
    // The badge is the same mark for `must || rec`, but the rank read `must`
    // first — so a row the engine both required and recommended sorted with the
    // trip's own rows and floated to the top of the category.
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, { starters: [
      { name: 'Recommended Pick', cat: 'Clothing', wt: 100, must: true, rec: true,
        why: 'Recommended \u00b7 take this one' },
      { name: 'Required Base', cat: 'Clothing', wt: 200, must: true, rec: false,
        why: 'Required \u00b7 you need to wear this' },
      { name: 'Plain Extra', cat: 'Clothing', wt: 50, must: false, rec: false,
        why: 'Extras \u00b7 maybe' }
    ] });
    const names = () => [].slice.call(dock.querySelectorAll('.gpa-item-name')).map((e) => e.textContent);
    t.assert(names().join('|') === 'Required Base|Plain Extra|Recommended Pick',
      'required first, plain next, recommended LAST (got ' + names().join('|') + ')');
    const badges = [].slice.call(dock.querySelectorAll('.gp-badge-rec'));
    t.assert(badges.length === 1,
      'only the RECOMMENDED row wears the mark (got ' + badges.length + ')');
    t.assert(dock.querySelectorAll('.gpa-item')[2].querySelector('.gp-badge-rec') !== null,
      'and that row is the LAST one — a required row keeps its place without the badge');
  });

  await tester.group('a MANUAL pack gets the starters, never an ultralight trade', (t) => {
    // User report: "if I switch from recommendations to manual, the pack advice
    // is not updated, or at least it doesn't seem to recommend me anything."
    // `_strategyModeDelta('ultralight')` compares RECOMMENDED with ULTRALIGHT —
    // two lists the user is not holding — so on a manual pack it printed a
    // trade about somebody else's list while the rows that DO answer "what this
    // trip asks for that you lack" sat underneath it, unchanged.
    const dom = createDom();
    const model = (mode, over) => buildSandbox(dom, {
      storage: { td_gear_pack_strategy: mode, td_gear_checklist: '{}' },
    }).sb.gearPackAdviceModel(Object.assign({ starters: STARTERS_A }, over || {}));

    const manual = model('manual');
    t.assert(manual.mode === 'manual', 'the card answers the stored mode (got ' + manual.mode + ')');
    t.assert(manual.delta === null,
      'and states NO trade — that comparison is between two lists this pack is not holding');
    // Grouped by category, but every starter is in there: the manual mode's own
    // advice is what the card says instead of a trade it cannot make.
    const starterNames = (manual.starters || []).reduce((acc, g) => acc.concat((g.items || []).map((i) => i.name)), []);
    t.assert(starterNames.length === STARTERS_A.length
      && STARTERS_A.every((s) => starterNames.indexOf(s.name) !== -1),
      'what it does state is the manual mode\u2019s own advice: the starters (got '
        + JSON.stringify(starterNames) + ')');

    // The gate is about MANUAL, not about the delta being unavailable: the same
    // host and the same pack under Recommended still answer with a comparison.
    const rec = model('recommended');
    t.assert(rec.mode === 'recommended' && rec.delta !== null,
      'recommended still answers with the engine\u2019s comparison');

    // A pack the forecast shuts out IS a manual pack — the host forces the mode,
    // so the card must not describe a trade it cannot make.
    const gated = model('recommended', { needsForecast: true });
    t.assert(gated.mode === 'manual' && gated.delta === null,
      'and a gated pack is manual too: no trade, no mode it cannot honour');
  });

  await tester.group('a swap is offered while its row is still UNTICKED', (t) => {
    // User report: "Im packing a heavier pack … it should detect that I already
    // have in my checklist a heavier pack and suggest a swap, right? it only does
    // that if I mark the heavier pack as 'packed'". The model HAD the swap — the
    // scan reads presence, not the tick — but the empty-pack branch rendered only
    // the starters, so the card withheld advice it already held until the first
    // tick. The block now composes with that branch.
    const sandbox = buildSandbox(createDom(), {
      storage: { td_gear_pack_strategy: 'manual', td_gear_checklist: JSON.stringify({ 'Aether 65 Backpack': false }) },
    });
    const model = (over) => Object.assign({
      mode: 'manual',
      needsForecast: false,
      canUndo: false,
      canSwitchMode: false,
      progress: { packed: 0, total: 1, pct: 0 },
      packable: { total: 1, remaining: 1 },
      delta: null,
      starters: [{
        key: 'Backpack', cat: 'Backpack', label: 'Backpack',
        items: [{ id: 0, icon: '🎒', name: 'Daypack 20–25 L', sub: 'Pack', wt: 450, must: false, rec: true, why: '', trigger: '' }],
      }],
      swaps: [{
        name: 'Aether 65 Backpack', wt: 1800, to: 'Daypack 20–25 L', toWt: 450, savesG: 1350,
        cat: 'Backpack', layer: 'carry', present: true, packed: false,
      }],
    }, over || {});

    const html = sandbox.sb.buildGearPackAdviceHtml(model());
    t.assert(html.indexOf('gpa-block gpa-swaps') !== -1,
      'nothing ticked, and the swap block still renders');
    t.assert(html.indexOf('Aether 65 Backpack') !== -1 && html.indexOf('Daypack 20–25 L') !== -1,
      'it names the row on the list and the lighter pick that replaces it');
    t.assert(html.indexOf('data-gpa-swap="0"') !== -1,
      'and carries the one-press write, so the advice is actionable where it appears');
    // COMPOSED, not replaced: the list of what the trip still asks for is a
    // different question and keeps its own block above the swaps.
    t.assert(html.indexOf('gpa-block gpa-starters') !== -1
      && html.indexOf('gpa-block gpa-starters') < html.indexOf('gpa-block gpa-swaps'),
      'the starters keep their block, and the swaps follow it');

    // The same advice survives the transition: ticking the row is not what makes
    // it exist, so the block is there before AND after.
    const ticked = sandbox.sb.buildGearPackAdviceHtml(model({ progress: { packed: 1, total: 1, pct: 100 } }));
    t.assert(ticked.indexOf('gpa-block gpa-swaps') !== -1 && ticked.indexOf('data-gpa-swap="0"') !== -1,
      'and it is the same block once the row is ticked, not a second kind of advice');

    // No rows on the list → no scan → nothing to say, and the card must not
    // invent an empty swap block under the empty state.
    const bare = sandbox.sb.buildGearPackAdviceHtml(model({ starters: [], swaps: [] }));
    t.assert(bare.indexOf('gpa-swaps') === -1, 'an empty scan prints no swap block');

    // …and the two must not CONTRADICT each other. Every row ticked with a swap
    // still on offer printed "Nothing left to pack" directly under the swap
    // rows (user report: "if we are showing lighter swaps, we don't need to show
    // that nothing left to pack"). "Nothing worth swapping" under those same
    // rows is the same claim and is suppressed with it.
    const allTickedWithSwap = sandbox.sb.buildGearPackAdviceHtml(model({
      mode: 'ultralight',
      starters: [],
      progress: { packed: 1, total: 1, pct: 100 },
      packable: { total: 1, remaining: 0 },
    }));
    t.assert(allTickedWithSwap.indexOf('gpa-block gpa-swaps') !== -1
      && allTickedWithSwap.indexOf('gpa-done') === -1,
      'a fully ticked pack with a swap on offer drops "Nothing left to pack"');
    t.assert(allTickedWithSwap.indexOf('Nothing worth swapping') === -1,
      'and does not replace it with "Nothing worth swapping" under the same rows');

    // The completion is still the card's sentence when the scan finds nothing —
    // the guard is about the block on screen, not about hiding the state.
    const allTickedNoSwap = sandbox.sb.buildGearPackAdviceHtml(model({
      mode: 'ultralight',
      starters: [],
      swaps: [],
      progress: { packed: 1, total: 1, pct: 100 },
      packable: { total: 1, remaining: 0 },
    }));
    t.assert(allTickedNoSwap.indexOf('gpa-done') !== -1,
      'with no swaps on offer the completion still renders');
  });

  await tester.group('the swaps warning opens the per-swap reasons, and stays quiet without one', (t) => {
    // User request: "add a warning if the elements shown may not fit the trip or
    // if they are risky, if user taps on this warning we show the items shown in
    // the lighter swaps and we explain each one … it is lighter but it is not
    // best for temperature, or best for your activity". The verdict is Core's
    // (`swap.risk`, from `GearKit.matchAxes`); the card only words it.
    const risky = {
      name: 'Winter Static Layer', wt: 520, to: 'Summer Static Layer', toWt: 210, savesG: 310,
      cat: 'Clothing', layer: 'static', present: true, packed: true,
      risk: { temp: true, act: false, tripTemp: '2–4°C', itemTemp: '15–17°C', actKey: 'hiking' },
    };
    const riskyAct = {
      name: 'Rain Shell', wt: 320, to: 'Cycling Shell', toWt: 180, savesG: 140,
      cat: 'Clothing', layer: 'shell', present: true, packed: true,
      risk: { temp: false, act: true, tripTemp: '2–4°C', itemTemp: '2–4°C', actKey: 'hiking' },
    };
    const safe = {
      name: 'Beanie', wt: 60, to: 'UL Beanie', toWt: 30, savesG: 30,
      cat: 'Accessories', layer: 'acc', present: true, packed: true, risk: null,
    };
    const model = (swaps) => ({
      mode: 'manual', needsForecast: false, canUndo: false, canSwitchMode: false,
      progress: { packed: 3, total: 3, pct: 100 }, packable: { total: 3, remaining: 0 },
      delta: null, starters: [], swaps,
    });
    const sandbox = buildSandbox(createDom(), EMPTY_PACK);

    // ONE risky row: the warning is ON THAT ROW (user request 2026-11-18: "instead
    // of having a separated component … highlight that specific item and then
    // show expanded the explanation"), and the reason names the band the trip
    // needs AND the band the item carries.
    const one = sandbox.sb.buildGearPackAdviceHtml(model([risky, safe]));
    t.assert(one.indexOf('data-gpa-swap-warn') === -1,
      'there is no separate summary above the list');
    t.assert(/class="gpa-row gpa-row--swap gpa-row--warn"/.test(one),
      'the row that costs fit is the one marked');
    t.assert(one.indexOf('data-gpa-swap-why="0"') !== -1
      && one.indexOf('aria-haspopup="dialog"') !== -1
      && one.indexOf('gpa-swap-why-ico') === -1,
      'the row itself is the dialog trigger, with no icon button beside it');
    // The sentence itself lives in the DIALOG now (checked in the mounted block
    // below), so the rendered row only states that there is a reason.
    t.assert(one.indexOf('title="Why this swap may not suit this trip"') !== -1,
      'the row says it carries a reason');
    // THE TINT CARRIES A MARK (user request 2026-12-13: "add a little small top
    // left corner warning stroke svg … flagged with a yellow tint because it is
    // risky"), so the warning is not colour-only.
    t.assert(/gpa-warn-corner[\s\S]{0,200}<svg/.test(one),
      'the risky row draws a stroke warning at its top-left corner');
    t.assert((one.match(/gpa-warn-corner/g) || []).length === 1,
      'and only the risky row draws it (got '
        + (one.match(/gpa-warn-corner/g) || []).length + ')');
    t.assert(one.indexOf('class="gpa-swap-why"') === -1,
      'the explanation no longer sits inline under the row');
    t.assert(one.indexOf('data-gpa-swap-why="1"') === -1,
      'the safe row beside it carries no warning');
    // The risky row's text must be the row's press: a nested picker trigger
    // swallowed it and the dialog never opened (user report 2026-11-21).
    t.assert((one.match(/data-gpa-open-swap=/g) || []).length === 1,
      'only the safe row keeps a picker press, so the warn row\u2019s text opens the dialog');

    // TWO risky rows, one on each axis: each row states its OWN reason (the
    // activity one names the trip's activity, translated).
    const two = sandbox.sb.buildGearPackAdviceHtml(model([risky, riskyAct, safe]));
    t.assert((two.match(/gpa-row--warn/g) || []).length === 2,
      'only the risky rows are marked (got '
        + (two.match(/gpa-row--warn/g) || []).length + ')');
    const actDom = createDom();
    const actMounted = buildSandbox(actDom, EMPTY_PACK);
    actMounted.sb.gearPackLighterSwaps = function () { return [risky, riskyAct, safe]; };
    const actHost = actDom.mkEl('div');
    actMounted.sb.mountGearPackAdvice(actHost, { starters: [] });
    const actModals = [];
    actMounted.sb.window.globalShowSharedModal = function (o) { actModals.push(o); };
    actHost.querySelectorAll('[data-gpa-swap-why]')[1].dispatch('click');
    t.assert(actModals.length === 1
      && actModals[0].bodyHtml.indexOf('not rated for your activity (Hiking)') !== -1,
      'an off-activity swap says so in its dialog, naming the trip\u2019s activity');

    // NO RISK — no mark at all. A permanent "everything is fine" line over good
    // advice is noise, and the block must be exactly what it was before.
    const quiet = sandbox.sb.buildGearPackAdviceHtml(model([safe]));
    t.assert(quiet.indexOf('gpa-row--warn') === -1 && quiet.indexOf('data-gpa-swap-why') === -1,
      'a swap that fits the trip renders no warning at all');

    // TAPPING THE ROW opens the reason in a DIALOG (user request 2026-11-20).
    const dom = createDom();
    const mounted = buildSandbox(dom, EMPTY_PACK);
    mounted.sb.gearPackLighterSwaps = function () { return [risky, safe]; };
    const host = dom.mkEl('div');
    t.assert(mounted.sb.mountGearPackAdvice(host, { starters: [] }) === true, 'the card mounts');
    const row = host.querySelector('[data-gpa-swap-why]');
    t.assert(!!row, 'the mounted card marks the risky row as the trigger');
    const modals = [];
    mounted.sb.window.globalShowSharedModal = function (o) { modals.push(o); };
    row.dispatch('click');
    t.assert(modals.length === 1
      && /Why this swap may not suit this trip/.test(String(modals[0].title)),
      'one press opens the explanation in a dialog (got '
        + JSON.stringify(modals[0] || null).slice(0, 160) + ')');
    t.assert(modals.length === 1
      && modals[0].bodyHtml.indexOf('only works down to 15 °C') !== -1
      && modals[0].bodyHtml.indexOf('2–4°C') !== -1
      && modals[0].bodyHtml.indexOf('Winter Static Layer') !== -1,
      'and it names the swap, the °C the pick actually covers, and the band the trip needs');
    // THE PICK ITSELF, AND ONE WAY OUT (user request 2026-12-13: "add the stroke
    // svg or image of the item and a little bit of info … add an OK cta").
    t.assert(/class="gpa-why-vis"/.test(modals[0].bodyHtml)
      && /class="gpa-why-name"/.test(modals[0].bodyHtml),
      'the dialog draws the incoming item’s own visual beside its name');
    t.assert(/data-action="close-modal"/.test(String(modals[0].footerHtml || '')),
      'and it carries an OK button that closes it (got '
        + JSON.stringify(modals[0].footerHtml || null).slice(0, 120) + ')');

    // THE SAFE ROW'S PRESS opens the PAIR in its own dialog (user request
    // 2026-12-13: tapping the swap row "should be a similar dialog … including
    // their images or emojis or stroke svg and … info of both items … add an OK
    // CTA"), and the picker it used to be stays as the secondary press.
    const pairDom = createDom();
    const pairMounted = buildSandbox(pairDom, EMPTY_PACK);
    pairMounted.sb.gearPackLighterSwaps = function () { return [safe]; };
    const pairHost = pairDom.mkEl('div');
    pairMounted.sb.mountGearPackAdvice(pairHost, { starters: [] });
    const pairModals = [];
    pairMounted.sb.window.globalShowSharedModal = function (o) { pairModals.push(o); return null; };
    pairHost.querySelectorAll('[data-gpa-open-swap]')[0].dispatch('click');
    t.assert(pairModals.length === 1 && /Swap in detail/.test(String(pairModals[0].title)),
      'pressing a swap row opens the pair in a dialog (got '
        + JSON.stringify(pairModals[0] || null).slice(0, 160) + ')');
    t.assert(pairModals[0].bodyHtml.indexOf('Beanie') !== -1
      && pairModals[0].bodyHtml.indexOf('UL Beanie') !== -1,
      'and it names both halves of the swap');
    t.assert((pairModals[0].bodyHtml.match(/class="gpa-sd-vis"/g) || []).length === 2,
      'each half carries its own picture or glyph (got '
        + (pairModals[0].bodyHtml.match(/class="gpa-sd-vis"/g) || []).length + ')');
    // NO FOOTER (user request 2026-12-13: "remove" the footer bar) — the ✕,
    // Escape and a backdrop press are the way out of a read-only panel.
    t.assert(!pairModals[0].footerHtml,
      'the pair dialog carries no footer bar (got '
        + JSON.stringify(pairModals[0].footerHtml || null).slice(0, 120) + ')');

    // AN APPLIED SWAP IS NOT OFFERED AGAIN (user report 2026-12-13: "if the user
    // swap the item, the packadvice suggestion row about the swapping should be
    // removed"). The row scan re-reads the pack on every paint, so the press has
    // to record the decision the card filters by.
    const goneModel = model([{ name: 'Sleeping Quilt', wt: 700, to: 'Summer Quilt', toWt: 380, savesG: 320, cat: 'Sleep', present: true, packed: false, risk: null }]);
    t.assert(sandbox.sb.buildGearPackAdviceHtml(goneModel).indexOf('Summer Quilt') !== -1,
      'the pair is offered before the press');
    sandbox.sb.applyGearPackAdviceSwap({ name: 'Sleeping Quilt', to: 'Summer Quilt', cat: 'Sleep', toWt: 380, savesG: 320 });
    t.assert(sandbox.sb.buildGearPackAdviceHtml(goneModel).indexOf('Summer Quilt') === -1,
      'and the repaint after the press no longer offers the pair it just applied');

    // The engine stores a BAND LIST, not one range (user report 2026-11-20:
    // "its range is 12–14°C · 15–17°C · 21°C+" made the reader do the
    // comparison themselves). The dialog now quotes the number that decides it
    // — the lowest — against the band this trip runs.
    const multi = mounted.sb._swapWhyText({
      temp: true, act: false, tripTemp: '2–4°C', itemTemp: '12–14°C · 15–17°C · 21°C+',
    });
    t.assert(multi.indexOf('only works down to 12 °C') !== -1
      && multi.indexOf('2–4°C') !== -1
      && multi.indexOf('21°C+') === -1,
      'a three-band range states the one number that matters (got ' + multi + ')');
    t.assert(mounted.sb._swapWhyText({ temp: true, act: false, tripTemp: '2–4°C', itemTemp: '<5°C' })
      .indexOf('its range is <5°C') !== -1,
      'a range that states only an upper bound has no floor to quote and lists the bands as given');
    t.assert(!!row && row.getAttribute('tabindex') === '0', 'the row is reachable by keyboard');
  });

  await tester.group('the Ultralight sweep dialog lists every swap and its total saving', (t) => {
    // User request 2026-12-15: the Compare door beside "Ultralight is −454 g"
    // opens a dialog like "Swap in detail", but with all the swappable items
    // that make the pack Ultralight and the same 454 g total.
    const dom = createDom();
    const { sb } = buildSandbox(dom, EMPTY_PACK);
    const modals = [];
    sb.window.globalShowSharedModal = function (o) { modals.push(o); return null; };
    const delta = {
      dwG: -454,
      dropped: [
        { name: 'Backpack Black/Blue Aonijie Running 18L Fastpacking', cat: 'Shelter', layer: 'carry', wt: 325 },
        { name: 'Rain Shell', cat: 'Clothing', layer: 'shell', wt: 310 },
      ],
      added: [
        { name: 'Invisible Travel Waist Belt', cat: 'Shelter', layer: 'carry', wt: 26 },
        { name: 'UL Windbreaker', cat: 'Clothing', layer: 'shell', wt: 155 },
      ],
    };
    const opened = sb.openGearAdviceUltraSwapsDialog(delta);
    t.assert(opened === true && modals.length === 1, 'the sweep opens one shared modal');
    const body = String(modals[0] && modals[0].bodyHtml || '');
    t.assert(/Ultralight vs Recommended/.test(String(modals[0] && modals[0].title)),
      'it is titled as the comparison the chip promises');
    t.assert(body.indexOf('data-gpa-ultra-swaps="1"') !== -1
      && body.indexOf('data-gpa-ultra-total="454"') !== -1,
      'the body carries the full list hook and the 454 g total');
    t.assert(body.indexOf('Backpack Black/Blue Aonijie Running 18L Fastpacking') !== -1
      && body.indexOf('Invisible Travel Waist Belt') !== -1
      && body.indexOf('Rain Shell') !== -1
      && body.indexOf('UL Windbreaker') !== -1,
      'every pair names both the outgoing and incoming item');
    t.assert((body.match(/class="gpa-sd-pair"/g) || []).length === 2,
      'all pairs are rendered as swap cards (got ' + (body.match(/class="gpa-sd-pair"/g) || []).length + ')');
    t.assert((body.match(/class="gpa-sd-vis"/g) || []).length === 4,
      'each half of each pair carries its visual (got ' + (body.match(/class="gpa-sd-vis"/g) || []).length + ')');
    t.assert(body.indexOf('Saves 299 g') !== -1 && body.indexOf('Saves 155 g') !== -1
      && /<span class="gpa-sd-save">Saves 454 g<\/span>/.test(body),
      'each pair states its saving and the total pill states 454 g');
    t.assert(body.indexOf('Total saving') !== -1, 'the total is labelled, not just a bare pill');
    t.assert(!modals[0].footerHtml, 'the comparison is read-only — no footer bar');
  });

  await tester.group('a swap press scrolls to and glows the row it changed', async (t) => {
    // User request 2026-12-13: "highlight or glow the swapped row for a few
    // seconds, also scroll to that item in case the element is not visible in
    // the scroll view list". The row is drawn by the PACK's list, not by this
    // card, so the card looks it up in the document and points at it.
    const dom = createDom();
    const sb = buildSandbox(dom, EMPTY_PACK);
    const swap = {
      name: 'Beanie', wt: 60, to: 'UL Beanie', toWt: 30, savesG: 30,
      cat: 'Accessories', layer: 'acc', present: true, packed: true, risk: null,
    };
    sb.sb.gearPackLighterSwaps = function () { return [swap]; };
    const classes = new Set();
    const row = {
      _scrolled: 0,
      offsetWidth: 0,
      offsetParent: {},
      getAttribute(a) { return a === 'data-gp-item' ? 'UL Beanie' : null; },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      scrollIntoView() { this._scrolled += 1; },
    };
    const asked = [];
    dom.document.querySelectorAll = function (sel) {
      asked.push(sel);
      return sel === '[data-gp-item]' ? [row] : [];
    };
    const host = dom.mkEl('div');
    t.assert(sb.sb.mountGearPackAdvice(host, { starters: [] }) === true, 'the card mounts');
    host.querySelectorAll('[data-gpa-swap]')[0].dispatch('click');
    t.assert(asked.indexOf('[data-gp-item]') !== -1,
      'the press looks up the checklist row it changed');
    t.assert(row._scrolled === 1,
      'the swapped row is scrolled into view (got ' + row._scrolled + ')');
    t.assert(classes.has('gp-swapped'),
      'and it carries the pack glow class right after the swap');
    // …and the glow clears itself: a permanently lit row is worse than none.
    await new Promise((res) => setTimeout(res, 2500));
    t.assert(!classes.has('gp-swapped'), 'the glow clears itself after a few seconds');
  });

  await tester.group('the empty pack ready block is not shown', (t) => {
    // User request: remove the "Your checklist is ready to pack / Pack them all"
    // empty-ready block. With no starters and nothing ticked, the card falls
    // through to the plain empty state instead of offering the bulk write.
    const rows = {};
    for (let i = 1; i <= 22; i++) rows['Item ' + i] = false;
    const dom = createDom();
    const sandbox = buildSandbox(dom, {
      storage: { td_gear_pack_strategy: 'manual', td_gear_checklist: JSON.stringify(rows) },
    });
    sandbox.sb.window.gearPackChecklistProgress = {
      packableCount() { return { total: 21, remaining: 21 }; },
    };
    const m = sandbox.sb.gearPackAdviceModel({ starters: [] });
    t.assert(m.progress.total === 22,
      'precondition: the pack universe holds 22 rows (got ' + m.progress.total + ')');
    t.assert(m.packable && m.packable.total === 21 && m.packable.remaining === 21,
      'the model carries the bulk write\u2019s own subject counts');
    const html = sandbox.sb.buildGearPackAdviceHtml(m);
    t.assert(html.indexOf('Your checklist is ready to pack') === -1,
      'the ready-to-pack headline is gone');
    t.assert(html.indexOf('data-gpa-pack-all') === -1 || html.indexOf('gpa-done') === -1,
      'the ready-to-pack bulk-write block is not rendered');
    // NOT A HEAD ALONE (user report 2026-12-13: "I cannot expand this, or at
    // least it should show an empty state"). The card used to paint its head.
    // and nothing else in this state (user request 2026-11-30), so the collapse
    // switch on that head had nothing to open. The quiet state is back, and it is
    // what makes the card expandable.
    t.assert(html.indexOf('gpa-empty') !== -1 && html.indexOf('Nothing to advise right now') !== -1,
      'the quiet empty state is painted instead of a bare head');
    t.assert(html.indexOf('gpa-body') !== -1,
      'and the card carries a body for its collapse switch to open');

    // No bridge member: the model still reports what it knows without guessing.
    delete sandbox.sb.window.gearPackChecklistProgress;
    const fallback = sandbox.sb.gearPackAdviceModel({ starters: [] });
    t.assert(fallback.packable === null && fallback.progress.total === 22,
      'no count from the pack \u2192 the model says so instead of guessing');
  });

  await tester.group('the meals step asks the planner, and says nothing it cannot measure', (t) => {
    // User request: "if the user hasn't added meals or hydration using the
    // hydration & nutrition planner the pack advice should mention it (if that
    // plugin is enabled)". Three answers, and the third is the one that keeps
    // the card honest: unplanned, planned, and UNKNOWN (plugin off / bridges
    // not loaded) — the last says nothing at all rather than guessing empty.
    const model = (stubPicks) => {
      const sandbox = buildSandbox(createDom(), EMPTY_PACK);
      const win = sandbox.sb.window;
      win.MealLibrary = {
        surfaceTripKey: () => 'trip',
        getSelection: () => stubPicks,
        listLibrary: () => ([{ id: 'a', name: 'Oats', kind: 'cold', kcal: 400 }]),
      };
      // The planner answers FROM the picks, like the real `deriveMealPlan`: a
      // stub that always reports two servings would make every case "planned".
      win.MealPlanner = {
        deriveMealPlan: (opts) => {
          const n = Object.keys((opts && opts.chosen) || {}).length ? 2 : 0;
          return { days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: n ? 800 : 0, count: n } };
        },
      };
      return { m: sandbox.sb.gearPackAdviceModel({ starters: [] }), win };
    };

    const empty = model({});
    t.assert(empty.m.meals && empty.m.meals.planned === false,
      'no picks → the model says the plan is a step still to take');
    t.assert(model({ a: 2 }).m.meals.planned === true,
      'picks → planned (the planner has been used, so the card stops asking)');

    // Rows the planner already wrote count as USE even with no picks loaded —
    // the planner can put rows on the checklist without the library answering.
    const rowsSandbox = buildSandbox(createDom(), {
      storage: { td_gear_checklist: '{}', td_gear_plan_rows: JSON.stringify(['Oat porridge']) },
    });
    rowsSandbox.sb.window.MealLibrary = {
      surfaceTripKey: () => 'trip', getSelection: () => ({}),
      listLibrary: () => ([{ id: 'a', name: 'Oats', kind: 'cold', kcal: 400 }]),
    };
    rowsSandbox.sb.window.MealPlanner = { deriveMealPlan: () => ({ days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: 0, count: 0 } }) };
    t.assert(rowsSandbox.sb.gearPackAdviceModel({ starters: [] }).meals.planned === true,
      'a plan row already on the checklist is proof the planner was used');

    // The plugin GATE is asked by its catalogue id, and a question that cannot
    // be answered (plugin off) must not be reported as an empty plan.
    const offSandbox = buildSandbox(createDom(), EMPTY_PACK);
    const offWin = offSandbox.sb.window;
    offWin.globalIsPluginEnabled = () => false;
    offWin.MealLibrary = {
      surfaceTripKey: () => 'trip', getSelection: () => ({}),
      listLibrary: () => ([{ id: 'a', name: 'Oats', kind: 'cold', kcal: 400 }]),
    };
    offWin.MealPlanner = { deriveMealPlan: () => ({ days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: 0, count: 0 } }) };
    t.assert(offSandbox.sb.gearPackAdviceModel({ starters: [] }).meals === null,
      'the plugin off → meals is null, and the card says nothing about a plan it cannot answer for');

    // …and so is a boot where the planner's own bridges are not up yet.
    const noBridge = buildSandbox(createDom(), EMPTY_PACK).sb.gearPackAdviceModel({ starters: [] });
    t.assert(noBridge.meals === null,
      'no MealLibrary/MealPlanner in the page → the plan is UNKNOWN, not empty');

    // THE PRESS, through the card's real wiring: it opens the FULL planner
    // (the surface that owns meals and targets) and stops the click so it cannot
    // fall through to the card's own surface.
    const dom = createDom();
    const mounted = buildSandbox(dom, EMPTY_PACK);
    const opened = [];
    mounted.sb.window.MealLibrary = {
      surfaceTripKey: () => 'trip', getSelection: () => ({}),
      listLibrary: () => ([{ id: 'a', name: 'Oats', kind: 'cold', kcal: 400 }]),
    };
    mounted.sb.window.MealPlanner = { deriveMealPlan: () => ({ days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: 0, count: 0 } }) };
    mounted.sb.window.globalOpenWidgetFullPanel = (name) => { opened.push(name); return true; };
    const dock = buildRealSlot(dom);
    mounted.sb.mountGearPackAdvice(dock, { starters: [] });
    const btn = dock.querySelector('[data-gpa-plan-meals]');
    t.assert(!!btn && btn.textContent.indexOf('Plan meals') !== -1,
      'the card paints the meals control with its label');
    btn.dispatch('click');
    t.assert(opened.join(',') === 'HydrationTracker',
      'the press opens the Hydration & Nutrition full modal (got ' + opened.join(',') + ')');

    // A planned trip paints no such control at all — the nudge is the empty
    // state's, not chrome the card always carries.
    const plannedDom = createDom();
    const plannedSb = buildSandbox(plannedDom, EMPTY_PACK);
    plannedSb.sb.window.MealLibrary = {
      surfaceTripKey: () => 'trip', getSelection: () => ({ a: 2 }),
      listLibrary: () => ([{ id: 'a', name: 'Oats', kind: 'cold', kcal: 400 }]),
    };
    plannedSb.sb.window.MealPlanner = { deriveMealPlan: () => ({ days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: 800, count: 2 } }) };
    const plannedDock = buildRealSlot(plannedDom);
    plannedSb.sb.mountGearPackAdvice(plannedDock, { starters: [] });
    t.assert(!plannedDock.querySelector('[data-gpa-plan-meals]'),
      'a planned trip paints no meals control at all');
  });

  // ── The day's dark window (user request: "if detecting starting the trip or
  // finishing when it is dark, we need to recommend a headlamp"). The rule is
  // GearKit's; in MANUAL the lamp is a STARTER row in Essentials, written by the
  // card's own starter writer (user request: "integrate this recommendation
  // with the gpa-block gpa-starters … we are recommending headlamp, so let's add
  // it to the starter group -> Essentials").
  //
  // In an AUTO strategy it is NOT a card row at all (user report 2026-11-29:
  // "this shouldn't [be] recommended as a separated element if the user is using
  // the recommendation mode. it should be added to the gear checklist list
  // directly"): the pack injects the same row into its own Essentials group
  // (`gearPackDarkLampRow`), so these cases state the mode they are about. The
  // checklist half is pinned in GearPackWidget.tests.js. ─────────────────────
  await tester.group('the dark window recommends a headlamp as an Essentials starter row', (t) => {
    function mounted(opts) {
      const storage = Object.assign({
        td_gear_checklist: JSON.stringify(opts.checklist || {}),
        td_shell_designer_draft: JSON.stringify(opts.draft),
      }, opts.extra || {});
      const dom = createDom();
      const { sb } = buildSandbox(dom, { storage });
      sb.window.__tdLastWeatherData = opts.weather || null;
      const toasts = [];
      sb.window.globalShowToast = (a, b) => toasts.push([a, b]);
      // The pack's own mutation reads the current trip's result off the shared
      // store (`src/stores/lastApiResult.mjs`), which the shell publishes before
      // any modal mounts. The sandbox supplies the same three intents.
      const record = {};
      sb.window.ApiResults = {
        ensureObject: () => record,
        update: (fn) => { fn(record); return record; },
        peek: () => record,
        set: () => record,
      };
      const dock = buildRealSlot(dom);
      sb.mountGearPackAdvice(dock, { starters: [] });
      return { sb, dock, storage, toasts, html: dock.innerHTML };
    }

    // The lamp is a ROW on the starter list, so it is added through that list's
    // own press — there is no second button and no second write.
    function hasLampRow(html) {
      return String(html).indexOf('title="Add Headlamp"') !== -1;
    }

    // 1. A pre-dawn start puts the lamp on the Essentials list, and the row's
    //    own reason names the clock that asked for it. The advice is no longer a
    //    block of its own: one list, in the place the reader is already adding
    //    things from.
    // 0. A RECOMMENDED pack is not offered the lamp here: that mode DRAWS the
    //    list, and the lamp is one of its checklist rows.
    const recommended = mounted({
      draft: { origin: 'Sierra', startDate: '2026-08-01T04:30', durationHours: 10, activity: 'hike' },
      weather: { sunrise: '06:00', sunset: '20:00' },
    });
    t.assert(!hasLampRow(recommended.html),
      'a Recommended pack is never offered the lamp as a separate suggestion (got '
        + recommended.html + ')');

    const dark = mounted({
      draft: { origin: 'Sierra', startDate: '2026-08-01T04:30', durationHours: 10, activity: 'hike' },
      weather: { sunrise: '06:00', sunset: '20:00' },
      extra: { td_gear_pack_strategy: 'manual', td_gear_checklist: '{}' },
    });
    t.assert(dark.html.indexOf('data-gpa-dark') === -1,
      'the dark advice renders no block of its own any more');
    t.assert(dark.html.indexOf('gpa-block gpa-starters') !== -1 && hasLampRow(dark.html),
      'the lamp is a row on the starters block (got '
        + (dark.html.match(/gpa-starters[\s\S]{0,80}/) || [''])[0] + ')');
    t.assert(/data-gpa-starter="0"[^>]*aria-pressed="true"/.test(dark.html)
      && dark.html.indexOf('\u271A Essentials') !== -1,
      'under the Essentials category, which the selected chip already names');
    t.assert(dark.html.indexOf('gpa-items-cap') === -1
      && dark.html.indexOf('gpa-note--total') === -1,
      'and a one-category card repeats neither a caption nor a total (user report: '
        + '"Essentials 1 item \u00b7 60 g is repeated twice and then 1 item \u00b7 60 g known")');
    t.assert(/04:30/.test(dark.html),
      'and its own reason names the departure that made it dark (got '
        + (dark.html.match(/gpa-item-why">[^<]+/) || [''])[0] + ')');
    t.assert(dark.html.indexOf('>60 g<') !== -1,
      'weighing what the lamp is estimated at');
    t.assert(dark.html.indexOf('class="gp-badge gp-badge-rec gp-badge-ico"') !== -1,
      'and it wears the recommendation badge, because the clock recommends it');
    // …and NOT IN CLOSET, because this closet holds no light (user request: the
    // lamp row is missing the badge "if indeed the headlamp is not in the
    // closet"). The row is composed here, so its closet fact is READ.
    t.assert(dark.html.indexOf('gp-badge gp-badge-missing gp-badge-ico') !== -1,
      'the lamp row says NOT IN CLOSET when the closet has no light (got '
        + dark.html + ')');
    // An owned light drops the badge — the claim is read, not assumed.
    const lit = mounted({
      draft: { origin: 'Sierra', startDate: '2026-08-01T04:30', durationHours: 10, activity: 'hike' },
      weather: { sunrise: '06:00', sunset: '20:00' },
      extra: {
        td_gear_pack_strategy: 'manual',
        td_gear_closet: JSON.stringify([
          { name: 'NU25 400 LM Headlamp', category: 'Essentials', weight: 30 }
        ]),
      },
    });
    t.assert(hasLampRow(lit.html), 'precondition: the lamp is still recommended in the dark');
    t.assert(lit.html.indexOf('gp-badge-missing') === -1,
      'a headlamp already in the closet is never badged NOT IN CLOSET (got '
        + lit.html + ')');

    // 2. The row's press writes ONE headlamp row, through the card's starter
    //    writer, and the row retires because the pack now holds a light.
    const btn = dark.dock.querySelector('[data-gpa-starter-item]');
    t.assert(!!btn, 'the row carries its one press');
    btn.dispatch('click');
    const rows = JSON.parse(dark.storage.td_gear_checklist || '{}');
    const names = Object.keys(rows);
    t.assert(names.length === 1 && /headlamp|frontal/i.test(names[0]),
      'the press adds exactly one headlamp row (got ' + JSON.stringify(names) + ')');
    // The card repaints its BODY in place (the head survives), so the live
    // markup is the body's — reading the dock's cached string would assert on
    // the paint from before the press.
    const bodyNow = String(dark.dock.querySelector('.gpa-body').innerHTML);
    t.assert(!hasLampRow(bodyNow) && bodyNow.indexOf('data-gpa-dark') === -1,
      'and the row is gone once the pack holds a light');

    // 3. The ordinary day trip is left alone: this is an exception, not a rule
    //    that tells every pack to carry a lamp.
    const daytime = mounted({
      draft: { origin: 'Sierra', startDate: '2026-08-01T09:00', durationHours: 6, activity: 'hike' },
      weather: { sunrise: '06:00', sunset: '20:00' },
    });
    t.assert(!hasLampRow(daytime.html),
      'a 09:00–15:00 trip gets no headlamp row');

    // 4. Unknown is not dark: no forecast, or a date-only start, says nothing.
    const noWeather = mounted({ draft: { origin: 'Sierra', startDate: '2026-08-01T04:30', durationHours: 10 } });
    t.assert(!hasLampRow(noWeather.html),
      'no sun times means no claim about the light');
    const noClock = mounted({
      draft: { origin: 'Sierra', startDate: '2026-08-01', durationHours: 10 },
      weather: { sunrise: '06:00', sunset: '20:00' },
    });
    t.assert(!hasLampRow(noClock.html),
      'a date-only start carries no clock to judge');

    // 5. A pack that already carries a light is not told to add one — the test
    //    is the shared layer classifier, so a named lamp counts.
    const hasLamp = mounted({
      checklist: { 'Nitecore NU25 Headlamp': true },
      draft: { origin: 'Sierra', startDate: '2026-08-01T04:30', durationHours: 10 },
      weather: { sunrise: '06:00', sunset: '20:00' },
    });
    t.assert(!hasLampRow(hasLamp.html),
      'a pack that already holds a headlamp gets no advice');
  });

  await tester.group('a starter row is added under the subcategory it was listed under', (t) => {
    // User report: "when adding these items they are showing in the incorrect
    // category" — pressing "Add these 7 items" filed UL Windbreaker (a Clothing
    // › Shell jacket) as Accessory › Detail, because the write passed the
    // CATEGORY only and the checklist re-derived a filing from the name.
    const sandbox = buildSandbox(createDom(), { storage: { td_gear_checklist: '{}' } });
    // The pack's mutation reads the current trip's result off the shared store,
    // which the shell publishes before any modal mounts (same stub as the
    // headlamp group below).
    const record = {};
    sandbox.sb.window.ApiResults = {
      ensureObject: () => record,
      update: (fn) => { fn(record); return record; },
      peek: () => record,
      set: () => record,
    };

    // 1. The model carries the row's OWN subcategory, through the same caption
    //    owner the pack rows and popovers read (a stored 'Clothing>Shell' is
    //    captioned by its bare token).
    const groups = sandbox.sb._groupStarters([
      { name: 'UL Windbreaker', cat: 'Clothing', wt: 85, subcategory: 'Clothing>Shell' },
      // A catalog GAP row has no subcategory of its own — its layer token is
      // the fallback the pack's own ghost repair uses.
      { name: 'Rain Shell', cat: 'Clothing', wt: 320, _layer: { cls: 'shell' } },
    ]);
    t.assert(groups.length === 1 && groups[0].items.length === 2,
      'precondition: both rows group under Clothing (got ' + JSON.stringify(groups.map((g) => g.items.length)) + ')');
    t.assert(groups[0].items[0].sub === 'Shell',
      'the owned row carries its own subcategory (got ' + JSON.stringify(groups[0].items[0]) + ')');
    t.assert(groups[0].items[1].sub === 'Shell',
      'and a gap row falls back to its layer token (got ' + JSON.stringify(groups[0].items[1]) + ')');

    // 2. The write hands it to the pack, so the stored placeholder files under
    //    the same subcategory the advice row showed.
    const wrote = sandbox.sb.applyGearPackAdviceStarters(groups[0]);
    t.assert(wrote === true, 'the starter press writes');
    // A plain add lands on the trip's own list (`lastApiResult.totalList`), and
    // THIS is the record the checklist draws the row from — so it is where the
    // filing has to survive.
    const added = (record.totalList || []).filter((r) => (r.name || r.item) === 'UL Windbreaker')[0] || null;
    t.assert(!!added, 'the press adds the row to the pack list (got '
      + JSON.stringify((record.totalList || []).map((r) => r.name || r.item)) + ')');
    t.assert(!!added && added.category === 'Clothing',
      'with its category (got ' + JSON.stringify(added) + ')');
    // The stored token is the taxonomy PAIR. A bare 'Shell' satisfied a /Shell/
    // test while no caption reader could use it — the row then rendered its
    // name-derived layer label ('Accessory · Detail'), which is exactly the
    // report this group pins (user report: "it added it with the wrong
    // subcategory … it does it with any element").
    t.assert(!!added && String(added.subcategory || '') === 'Clothing>Shell',
      'and its own subcategory in the shape every reader captions, so the row files under Clothing \u203A Shell instead of a name-derived guess (got '
      + JSON.stringify(added && added.subcategory) + ')');
  });

  await tester.group('adding a starter group writes the checklist once (2026-12-17)', (t) => {
    const sandbox = buildSandbox(createDom(), { storage: { td_gear_checklist: '{}' } });
    const record = {};
    sandbox.sb.window.ApiResults = {
      ensureObject: () => record,
      update: (fn) => { fn(record); return record; },
      peek: () => record,
      set: () => record,
    };
    const ls = sandbox.sb.window.localStorage;
    const origSet = ls.setItem.bind(ls);
    let checklistWrites = 0;
    ls.setItem = (k, v) => { if (k === 'td_gear_checklist') checklistWrites++; origSet(k, v); };
    const wrote = sandbox.sb.applyGearPackAdviceStarters({
      cat: 'Clothing',
      label: 'Clothing',
      items: [
        { name: 'Merino Base Layer', sub: 'Active', wt: 220 },
        { name: 'Rain Shell', sub: 'Shell', wt: 320 },
        { name: 'Fleece Midlayer', sub: 'Static', wt: 300 },
      ],
    });
    t.assert(wrote === true, 'the starter press writes');
    t.assert(checklistWrites === 1,
      'all starter rows land in one checklist write (got ' + checklistWrites + ')');
  });

  await tester.group('a starter row shows its glyph, and adds on its own', (t) => {
    // User report: "emoji is missing and allow me to add those elements
    // individually too". The list rendered a bare name and grams, and its only
    // write was the whole category.
    const storage = { td_gear_checklist: '{}' };
    const dom = createDom();
    const { sb } = buildSandbox(dom, { storage });
    const record = {};
    sb.window.ApiResults = {
      ensureObject: () => record,
      update: (fn) => { fn(record); return record; },
      peek: () => record,
      set: () => record,
    };
    const dock = buildRealSlot(dom);
    sb.mountGearPackAdvice(dock, {
      starters: [
        { name: 'Merino Wool Hiking Socks', cat: 'Clothing', subcategory: 'Clothing>Socks', wt: 60 },
        { name: 'Trail Running Shoes', cat: 'Clothing', subcategory: 'Clothing>Shoes', wt: 520 },
      ],
    });
    const html = String(dock.innerHTML);
    const ico = /<span class="gpa-item-ico"[^>]*>([^<]+)<\/span>/.exec(html);
    t.assert(!!ico && String(ico[1]).trim() !== '',
      'every starter row states its glyph (got ' + (ico ? JSON.stringify(ico[1]) : 'no icon span') + ')');

    const btns = dock.querySelectorAll('[data-gpa-starter-item]');
    t.assert(btns.length === 2, 'one press per listed row (got ' + btns.length + ')');
    t.assert(/data-gpa-starter-item="0:1"/.test(html),
      'and each press names the model row it writes, not a paint position (got '
        + (html.match(/data-gpa-starter-item="[^"]*"/g) || []).join(',') + ')');

    // Press the SECOND row only: one row lands, not the category.
    let target = null;
    for (let i = 0; i < btns.length; i++) {
      if (btns[i].getAttribute('data-gpa-starter-item') === '0:1') target = btns[i];
    }
    t.assert(!!target, 'the row press is in the painted list');
    if (target) target.dispatch('click');
    const names = (record.totalList || []).map((r) => r.name || r.item);
    t.assert(names.length === 1 && names[0] === 'Trail Running Shoes',
      'only the pressed row is added (got ' + JSON.stringify(names) + ')');

    // The category stays OPEN so the rest of the list can follow one by one.
    t.assert(String(dock.innerHTML).indexOf('data-gpa-starter-item') !== -1,
      'and the list stays for the rows still to add');
  });

  // THE COMPLETION CLAIM NEEDS A LIST THAT WAS COMPUTED (user report: manual
  // mode said "Nothing else this trip asks for" over a pack holding almost
  // nothing, and the trip's list appeared only after an unrelated row was
  // ticked — the empty starter list was UNKNOWN, not empty).
  await tester.group('a manual card makes no completion claim over an unpublished list', (t) => {
    const dom = createDom();
    const sandbox = buildSandbox(dom, {
      storage: {
        td_gear_pack_strategy: 'manual',
        td_gear_checklist: JSON.stringify({ 'Rain Shell': true }),
      },
    });
    const model = (known) => Object.assign(sandbox.sb.gearPackAdviceModel({ starters: [] }), {
      startersKnown: known, progress: { packed: 1, total: 5, pct: 20 },
    });
    const unknown = sandbox.sb.buildGearPackAdviceHtml(model(false));
    t.assert(unknown.indexOf('Nothing else this trip asks for') === -1,
      'an unpublished list claims nothing (got ' + unknown.slice(0, 240) + ')');
    const known = sandbox.sb.buildGearPackAdviceHtml(model(true));
    t.assert(known.indexOf('Nothing else this trip asks for') !== -1,
      'and a list that WAS computed and came back empty still states the trip is covered');
  });

  // A SWAP IS A REPLACE (user report: "this doesn't swap it adds the new item
  // without removing the old one"). The press was remove-then-add, and the two
  // halves wrote different lists, so the heavier row survived beside the lighter
  // one. It is now the pack's own replace action — one write, one slot.
  await tester.group('a swap press REPLACES the row instead of adding beside it', (t) => {
    const storage = { td_gear_checklist: JSON.stringify({ 'Fleece / Grid Jacket': true }) };
    const dom = createDom();
    const { sb } = buildSandbox(dom, { storage });
    const ok = sb.applyGearPackAdviceSwap({
      name: 'Fleece / Grid Jacket', wt: 250,
      to: 'Light Fleece / Grid Layer', toWt: 130, savesG: 120,
      cat: 'Clothing', layer: 'fleece', present: true, packed: true,
    });
    t.assert(ok === true, 'the press reports a real write');
    const after = JSON.parse(storage.td_gear_checklist || '{}');
    t.assert(!Object.prototype.hasOwnProperty.call(after, 'Fleece / Grid Jacket'),
      'the heavier row leaves the checklist (got ' + JSON.stringify(after) + ')');
    // …AND IT LANDS UNTICKED (user request 2026-12-13: "when swapping items do
    // not pack them automatically, just add them to the gear checklist"). The
    // slot is the source's; the tick is the reader's.
    t.assert(after['Light Fleece / Grid Layer'] === false,
      'and the lighter one takes its SLOT unpacked, ready to pack (got '
        + JSON.stringify(after) + ')');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });

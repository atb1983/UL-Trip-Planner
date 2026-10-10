/**
 * js/glance-mode.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * PR-15 — tests for the glance-mode density dial (js/glance-mode.mjs).
 *
 * The module is an IIFE that exposes window.GlanceMode, so it is loaded in a
 * vm sandbox with a mocked localStorage + a mocked widget DOM (the four card
 * grids) + a mocked WidgetRegistry that records every setWidgetState call.
 * Same no-deps SimpleTester pattern as js/app-cache.tests.js.
 *
 * Contracts pinned here:
 *   - Fail-closed reads: absent / malformed / non-boolean-bearing values ⇒ OFF.
 *   - Enabling collapses EVERY governed card, and nothing outside the grids.
 *   - Disabling restores the user's own per-card layout exactly.
 *   - apply() is idempotent and cannot be hijacked into an expand-all.
 *   - The stored shape is exactly {"enabled": boolean}.
 *   - The registry is the writer; the attribute contract is the fallback.
 *   - A card that mounts later (grid rebuilt) still obeys the dial.
 *   - toggle()/subscribe() and the documentElement data-glance mirror.
 *
 * Run with:  node js/glance-mode.tests.js   ·   npm test
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps runner (mirrors js/app-cache.tests.js)
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }

  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach((f) => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Mocks
// ─────────────────────────────────────────────────────────────────────────

function makeMockLocalStorage() {
  const store = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] || null,
    clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
    _peek: (k) => store[k],
  };
}

function makeMockSlot(id) {
  return {
    id: id,
    _attrs: {},
    getAttribute(n) { return this._attrs[n] != null ? this._attrs[n] : null; },
    setAttribute(n, v) { this._attrs[n] = String(v); },
    removeAttribute(n) { delete this._attrs[n]; },
    querySelector() { return null; },
  };
}

/**
 * The four governed grids, each with its own cards. `extra` renders a
 * [data-widget] card OUTSIDE the grids to prove the dial is scoped.
 */
function makeMockDom() {
  const layout = {
    'dw-focus-grid': ['slot-dash-a'],
    'dw-secondary-grid': ['slot-dash-b'],
    'ov-focus-grid': ['slot-at-a'],
    'ov-secondary-grid': ['slot-at-b'],
  };
  const grids = {};
  Object.keys(layout).forEach((gid) => {
    const slots = layout[gid].map(makeMockSlot);
    grids[gid] = {
      id: gid,
      _slots: slots,
      querySelectorAll(sel) { return sel === '[data-widget]' ? slots.slice() : []; },
    };
  });
  const outside = makeMockSlot('slot-outside');
  outside.parentNode = null;
  const htmlEl = {
    _attrs: {},
    setAttribute(n, v) { this._attrs[n] = String(v); },
    getAttribute(n) { return this._attrs[n] != null ? this._attrs[n] : null; },
    removeAttribute(n) { delete this._attrs[n]; },
  };
  return {
    grids,
    outside,
    htmlEl,
    document: {
      documentElement: htmlEl,
      getElementById(id) { return grids[id] || null; },
      addEventListener() {},
      querySelectorAll(sel) {
        if (sel === 'body [data-widget]') return [outside];
        return [];
      },
    },
  };
}

/**
 * A recording WidgetRegistry. The real one writes `data-widget-state` onto the
 * slot AND mirrors it onto the .widget wrapper, so this mock does the same —
 * otherwise the slot-attribute assertions below would be testing the mock's
 * abbreviation instead of the contract.
 */
function makeMockRegistry() {
  const states = {};
  const calls = [];
  return {
    _states: states,
    _calls: calls,
    getWidgetState(slot) { return slot.getAttribute('data-widget-state') || 'expanded'; },
    setWidgetState(slot, state) {
      calls.push(slot.id + ':' + state);
      states[slot.id] = state;
      if (slot && typeof slot.setAttribute === 'function') slot.setAttribute('data-widget-state', state);
      return true;
    },
    /** Test helper — simulate the user expanding a card by hand. */
    _userExpands(slot) {
      states[slot.id] = 'expanded';
      slot.setAttribute('data-widget-state', 'expanded');
    },
  };
}

/** Load the module source into a fresh context (no shared state between tests). */
function loadGlance(ls, dom, registry) {
  const src = fs.readFileSync(path.join(__dirname, 'glance-mode.mjs'), 'utf8');
  const ctx = vm.createContext({
    window: { localStorage: ls, WidgetRegistry: registry || null, addEventListener() {} },
    document: dom.document,
    setTimeout,
    clearTimeout,
    console,
    JSON,
  });
  vm.runInContext(src, ctx);
  if (!ctx.window.GlanceMode) throw new Error('glance-mode.mjs IIFE did not set window.GlanceMode');
  return ctx.window.GlanceMode;
}

/** All governed slot ids, for whole-canvas assertions. */
const GOVERNED = ['slot-dash-a', 'slot-dash-b', 'slot-at-a', 'slot-at-b'];

function statesOf(dom) {
  const out = {};
  GOVERNED.forEach((id) => {
    const grid = ['dw-focus-grid', 'dw-secondary-grid', 'ov-focus-grid', 'ov-secondary-grid']
      .map((g) => dom.grids[g])
      .find((g) => g._slots.some((s) => s.id === id));
    const slot = grid._slots.find((s) => s.id === id);
    out[id] = slot.getAttribute('data-widget-state') || 'expanded';
  });
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // 1. Fail-closed reads. A density dial that guesses is worse than one that
  //    leaves the layout the user already understands.
  await tester.group('GlanceMode — a missing or malformed preference is OFF', (t) => {
    const cases = [
      [null, 'no stored key at all'],
      ['', 'empty string'],
      ['null', 'JSON null'],
      ['[]', 'JSON array'],
      ['{}', 'an object with no enabled flag'],
      ['{"enabled":"yes"}', 'a non-boolean enabled value'],
      ['not json at all', 'malformed JSON'],
      ['0', '"0"'],
      ['false', '"false"'],
    ];
    cases.forEach(([raw, label]) => {
      const ls = makeMockLocalStorage();
      if (raw !== null) ls.setItem('td_glance_mode', raw);
      const dom = makeMockDom();
      const glance = loadGlance(ls, dom, makeMockRegistry());
      t.assert(glance.isEnabled() === false, `OFF for ${label}`);
    });
  });

  // 2. The ON values the contract accepts — both the object shape this module
  //    writes and the bare strings a hand-edited value might hold.
  await tester.group('GlanceMode — the accepted ON shapes are ON', (t) => {
    [['{"enabled":true}', 'the object shape'], ['1', '"1"'], ['true', '"true"']].forEach(([raw, label]) => {
      const ls = makeMockLocalStorage();
      ls.setItem('td_glance_mode', raw);
      const dom = makeMockDom();
      const glance = loadGlance(ls, dom, makeMockRegistry());
      t.assert(glance.isEnabled() === true, `ON for ${label}`);
    });
  });

  // 3. Enabling collapses EVERY governed card, through the registry, and
  //    touches nothing outside the grids.
  await tester.group('GlanceMode — enabling collapses every card on both surfaces', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const reg = makeMockRegistry();
    const glance = loadGlance(ls, dom, reg);

    t.assert(glance.isEnabled() === false, 'starts OFF with no stored preference');
    const applied = glance.apply();
    t.assert(applied === 0, 'apply() while OFF collapses nothing (got ' + applied + ')');
    t.assert(reg._calls.length === 0, 'apply() while OFF never touches the registry');

    glance.set(true);
    const states = statesOf(dom);
    GOVERNED.forEach((id) => {
      t.assert(states[id] === 'mini', `card ${id} is a one-line summary (got ${states[id]})`);
    });
    t.assert(dom.outside.getAttribute('data-widget-state') === null,
      'a card outside the governed grids is untouched');
    t.assert(reg._calls.filter((c) => c.indexOf(':mini') !== -1).length === GOVERNED.length,
      'every collapse went through WidgetRegistry.setWidgetState (the single writer)');
    t.assert(glance.snapshot().enabled === true, 'snapshot() reports the dial as on');
  });

  // 4. Disabling restores the user's OWN layout — the point of remembering
  //    instead of expanding everything.
  await tester.group('GlanceMode — disabling restores the layout the user had', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const reg = makeMockRegistry();
    const glance = loadGlance(ls, dom, reg);

    // The user's own layout: one card collapsed, the rest open.
    reg.setWidgetState(dom.grids['dw-secondary-grid']._slots[0], 'mini');
    glance.set(true);
    t.assert(statesOf(dom)['slot-dash-b'] === 'mini', 'the already-collapsed card stays collapsed');

    glance.set(false);
    const after = statesOf(dom);
    t.assert(after['slot-dash-b'] === 'mini', 'a card the user had collapsed comes back collapsed');
    t.assert(after['slot-dash-a'] === 'expanded', 'a card the user had open comes back open');
    t.assert(after['slot-at-a'] === 'expanded' && after['slot-at-b'] === 'expanded',
      'both Active Trip cards come back open');
  });

  // 5. Anti-hijack: a manual expand WHILE the dial is on is not adopted as the
  //    remembered state, so switching off cannot silently become expand-all.
  await tester.group('GlanceMode — a manual expand while ON is not adopted', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const reg = makeMockRegistry();
    const glance = loadGlance(ls, dom, reg);

    const focusSlot = dom.grids['ov-focus-grid']._slots[0];
    reg.setWidgetState(focusSlot, 'mini');   // user had it collapsed
    glance.set(true);

    reg._userExpands(focusSlot);             // the user opens it by hand
    t.assert(glance.apply() === GOVERNED.length, 'apply() is safe to call again (arrange passes do)');
    t.assert(statesOf(dom)['slot-at-a'] === 'mini',
      'the dial re-asserts its collapse after a manual expand');

    glance.set(false);
    t.assert(statesOf(dom)['slot-at-a'] === 'mini',
      'and switching off restores the state from BEFORE the dial, not the manual expand');
  });

  // 6. Idempotence + persistence shape + a card that mounts later.
  await tester.group('GlanceMode — one stored shape, and late mounts still obey', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const reg = makeMockRegistry();
    const glance = loadGlance(ls, dom, reg);

    glance.set(true);
    t.assert(ls._peek('td_glance_mode') === '{"enabled":true}',
      'the stored value is exactly the documented shape (got ' + ls._peek('td_glance_mode') + ')');
    const firstCount = glance.apply();
    t.assert(firstCount === GOVERNED.length, 'a repeat apply() covers the same cards');
    t.assert(reg._calls.filter((c) => c.indexOf(':mini') !== -1).length === GOVERNED.length * 2,
      'and re-collapses them through the registry (idempotent, not skipped)');

    // A card that mounts later (grid rebuilt) must obey the dial.
    const late = makeMockSlot('slot-at-late');
    dom.grids['ov-secondary-grid']._slots.push(late);
    glance.apply();
    t.assert(late.getAttribute('data-widget-state') === 'mini',
      'a card that mounts while the dial is on is collapsed too');

    glance.set(false);
    t.assert(ls._peek('td_glance_mode') === '{"enabled":false}', 'switching off persists the OFF shape');
  });

  // 7. The registry is the writer; the raw attribute contract is the fallback
  //    (early boot, sandboxes). Both must work.
  await tester.group('GlanceMode — works without WidgetRegistry (attribute fallback)', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const glance = loadGlance(ls, dom, null);

    glance.set(true);
    t.assert(statesOf(dom)['slot-dash-a'] === 'mini',
      'no registry ⇒ the slot attribute carries the collapsed state');
    glance.set(false);
    t.assert(statesOf(dom)['slot-dash-a'] === 'expanded',
      'and the fallback restores the open state');
  });

  // 8. toggle / subscribe / unsubscribe and the documentElement mirror.
  await tester.group('GlanceMode — toggle, subscribers and the DOM mirror', (t) => {
    const ls = makeMockLocalStorage();
    const dom = makeMockDom();
    const glance = loadGlance(ls, dom, makeMockRegistry());

    const seen = [];
    const off = glance.subscribe((on) => seen.push(on));
    t.assert(glance.toggle() === true, 'toggle() from OFF turns it on');
    t.assert(glance.toggle() === false, 'toggle() from ON turns it off');
    t.assert(seen.length === 2 && seen[0] === true && seen[1] === false,
      'both subscribers were notified in order (got ' + JSON.stringify(seen) + ')');
    off();
    glance.set(true);
    t.assert(seen.length === 2, 'unsubscribing stops notifications');
    glance.set(true);
    t.assert(seen.length === 2, 'setting the value it already has changes nothing');

    t.assert(dom.htmlEl.getAttribute('data-glance') === 'on',
      'the document element mirrors the dial for CSS + browser assertions');
    glance.set(false);
    t.assert(dom.htmlEl.getAttribute('data-glance') === 'off', 'and mirrors the OFF state');
  });

  // 9. A persisted ON preference is applied at load — the deferred boot pass,
  //    not just a later user click.
  await tester.group('GlanceMode — a persisted ON preference collapses at boot', async (t) => {
    const ls = makeMockLocalStorage();
    ls.setItem('td_glance_mode', '{"enabled":true}');
    const dom = makeMockDom();
    const reg = makeMockRegistry();
    const glance = loadGlance(ls, dom, reg);
    t.assert(glance.isEnabled() === true, 'the stored preference is read at load');

    await new Promise((r) => setTimeout(r, 10)); // let the deferred apply run
    t.assert(statesOf(dom)['slot-dash-a'] === 'mini',
      'the boot pass collapsed the cards without any user action');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1));

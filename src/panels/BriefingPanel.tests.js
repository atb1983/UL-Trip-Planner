/**
 * BriefingPanel.tests.js — Trip Dialer companion card host-contract tests.
 *
 * Regression coverage for the 2026-09 audit (docs/trip-guide-widget-spec.md
 * §15 D2 / D8):
 *   1. Source contract — no ESM imports, window.BriefingPanel contract intact.
 *   2. ONE renderer resolver — the initial mount and the live refresh both go
 *      through _brTripDialerCardHtml, so the card cannot silently swap to the
 *      host's legacy fallback after the first trip/weather/gear/storage event.
 *   3. Delegated activation — the click/keydown listener lives on the panel
 *      slot, so Enter/Space still open the full Trip Dialer panel after the
 *      refresh replaces the card node via outerHTML.
 *   4. Legacy fallback — still renders pre-bridge, is keyboard reachable
 *      (role/tabindex), and carries no inline onclick.
 *
 * Run:    node src/panels/BriefingPanel.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; } else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

const mjsSrc = fs.readFileSync(path.join(__dirname, 'BriefingPanel.mjs'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, 'BriefingPanel.css'), 'utf8');
const companionSrc = fs.readFileSync(path.join(__dirname, '../components/TripDialerCompanionCard.mjs'), 'utf8');
// The shared place-name owner (js/route-ui-helpers.mjs) loads BEFORE this panel
// in index-shell.html. The tests run the REAL module (not a hand-written stub)
// wherever the panel's own contract depends on it, so a group cannot pass
// against a fake that happens to answer the way the old private regex did.
const routeHelpersSrc = fs.readFileSync(path.join(__dirname, '../../js/route-ui-helpers.mjs'), 'utf8');
// The REAL collapsible-card owner. Loading its SOURCE (exports stripped) means
// the `window.CardToggle` bridge the panel reaches for is the shipped one, so a
// behavioural assertion cannot pass against a hand-written stand-in — which is
// how the panel's private copy looked correct for as long as it did.
const cardToggleSrc = fs.readFileSync(path.join(__dirname, '../../js/card-toggle.mjs'), 'utf8');
function stripEsm(src) {
  return src.split('\n').filter((line) => !/^\s*import\b/.test(line)).join('\n').replace(/^\s*export\s+/gm, '');
}

// The canonical card renderer's output is stubbed with a marker so the tests
// can prove WHICH renderer produced the markup (both real renderers share the
// same class names, so a class assertion could not tell them apart).
const CANONICAL_MARK = 'data-renderer="canonical"';

function mkLocalStorage(store) {
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
}

function mkNode(getAttribute, html) {
  const listeners = {};
  const node = {
    _listeners: listeners,
    _html: html,
    getAttribute: getAttribute,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    setAttribute() {},
    querySelector() { return null; },
    classList: { contains() { return false; } },
    children: [],
    style: {},
    fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev || { stopPropagation() {} })); },
  };
  Object.defineProperty(node, 'textContent', { get() { return this._text || ''; }, set(v) { this._text = String(v); }, configurable: true });
  return node;
}

// Minimal slot mock: string-backed innerHTML plus the handful of node accessors
// the panel touches, so _brRefreshTripDialerCard's outerHTML swap actually runs.
function buildMockSlot(win) {
  const slot = {
    _innerHTML: '',
    _windowListeners: {},
    isConnected: true,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) { (this._slotListeners = this._slotListeners || {})[type] = (this._slotListeners[type] || []).concat(fn); },
    removeEventListener() {},
    fire(type, ev) { const l = (this._slotListeners || {})[type] || []; l.forEach(fn => fn(ev)); },
    querySelector(sel) {
      if (sel === '.br-card--tripprep' || sel === '[data-trip-dialer-companion="1"]') {
        if (this._innerHTML.indexOf('br-card--tripprep') === -1) return null;
        const self = this;
        const card = mkNode((name) => (name === 'aria-expanded' ? 'true' : null), this._innerHTML);
        Object.defineProperty(card, 'outerHTML', {
          get() { return self._innerHTML; },
          set(v) {
            const open = self._innerHTML.indexOf('<div class="br-card br-card--tripprep');
            const end = self._innerHTML.indexOf('<div class="br-card br-card--conditions"');
            self._innerHTML = self._innerHTML.slice(0, open) + String(v) + self._innerHTML.slice(end === -1 ? self._innerHTML.length : end);
          },
          configurable: true,
        });
        card.remove = () => {};
        card.parentElement = null;
        card.querySelector = (s) => (s === '.br-card-toggle' ? mkNode((n) => (n === 'aria-expanded' ? 'true' : null), '') : null);
        return card;
      }
      if (sel === '.br-card--tripprep .br-card-toggle') {
        return this._innerHTML.indexOf('br-card-toggle') === -1 ? null : mkNode((n) => (n === 'aria-expanded' ? 'true' : null), '');
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = Object.assign({
    td_shell_designer_draft: JSON.stringify({ origin: 'Boulder', destination: 'Estes Park', startDate: '2099-05-01T07:00' }),
  }, opts.storage || {});
  const opened = [];
  const winListeners = {};
  const win = {
    localStorage: mkLocalStorage(store),
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener() {},
    globalOpenWidgetFullPanel(id) { opened.push(['full', id]); },
    globalShowPanel(id) { opened.push(['panel', id]); },
    // The canonical trip-shape seam (GearPackCore `_tripShapeFacts`). The
    // pitch pillar is overnight-only and the card FAILS CLOSED without this,
    // so the default is an overnight trip and the day-trip cases override it.
    // A sandbox that leaves it out would silently score every fixture as a
    // day trip and quietly drop the pitch pillar from all of them.
    __tdTripShapeFacts: function () { return { shape: 'overnight', overnight: true, quick: false }; },
  };
  if (opts.companionRenderer) win.TripDialerCompanionCard = opts.companionRenderer;
  if (opts.i18nDict) win.i18nDict = opts.i18nDict;
  if (opts.winExtras) Object.assign(win, opts.winExtras);
  const sb = {
    console: console,
    window: win,
    _isPluginEnabled: () => true,
    _opened: opened,
    _fireWindow(type, ev) { (winListeners[type] || []).slice().forEach(fn => fn(ev || {})); },
  };
  vm.createContext(sb);
  // The shared owner first, exactly as index-shell.html orders it.
  vm.runInContext(stripEsm(routeHelpersSrc), sb);
  vm.runInContext(stripEsm(cardToggleSrc), sb);   // publishes window.CardToggle
  vm.runInContext(stripEsm(mjsSrc), sb);
  return sb;
}

function canonicalRenderer() {
  const calls = { render: 0, collect: 0 };
  return {
    calls,
    render() { calls.render++; return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1" ' + CANONICAL_MARK + '>canonical</div>'; },
    collect(draft) { calls.collect++; return { draft: draft }; },
  };
}

function targetInside(classes) {
  const list = classes || [];
  return {
    tagName: 'DIV',
    closest(sel) { return list.indexOf(sel) === -1 ? null : { classList: { contains: () => true } }; },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('the companion gear cell reads the pack\u2019s pair, not the stored checklist key', (t) => {
    // User report: the gear stat read stale ("0/3 pkd") while the pack held more.
    // `td_gear_checklist` only has an entry for rows written to it, and the rows
    // the active plan draws live on the plan — so counting that key under-counts
    // the trip. The pack's bridge counts the list it DREW; the cell states that
    // pair, exactly as the Gear card does.
    const DRAFT = JSON.stringify({ origin: 'Trailhead', destination: 'Estes Park', startDate: '2099-05-01T07:00' });
    const sb = buildSandbox({
      storage: { td_gear_checklist: JSON.stringify({ Headlamp: false }) },
      winExtras: { gearPackChecklistProgress: function () { return { packed: 9, total: 12 }; } },
    });
    const html = vm.runInContext('_brTripDialerCompanionHtml(' + DRAFT + ')', sb);
    t.assert(html.indexOf('9/12 pkd') !== -1,
      'the gear cell states the pack bridge\u2019s pair (got '
        + (html.match(/<strong class="br-tp-val" title="[^"]*">[^<]*/g) || []).join(' | ') + ')');
    t.assert(html.indexOf('0/1 pkd') === -1,
      'and no longer counts the single stored checklist key');
  });

  await tester.group('BriefingPanel.mjs: static source contract (window panel object)', (t) => {
    // The "NO import statements" assertion this replaces was load-bearing for the
    // wrong reason, and it licensed a private copy of the shared toggle. The real
    // contract is a BUILD one: an INLINED include has its imports stripped, so an
    // import added here passes every suite and disappears from the bundle
    // (measured — see §25.91). Assert the constraint that is actually true.
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'BriefingPanel.mjs declares no import — an inlined include would lose it to the build');
    t.assert(/key: BR_TRIPPREP_EXPANDED_KEY/.test(mjsSrc) && /td_trip_dialer_companion_expanded/.test(mjsSrc),
      'the Trip Prep card persists its collapse under its OWN td_*_expanded key');
    t.assert(/keep: '.br-card-head, .br-card-sep'/.test(mjsSrc),
      "and keeps the head + separator visible — a wrong `keep` collapses the card with no way back");
    // The bridge is resolved INSIDE the function, not captured at include time:
    // a module script and an inlined include have no defined order.
    t.assert(/window\.CardToggle/.test(mjsSrc)
      && !/^var\s+\w+\s*=\s*window\.CardToggle/m.test(mjsSrc),
      'the CardToggle bridge is read at CALL time, never captured at include-evaluation time');
    t.assert(!/_brWireTripDialerToggle[\s\S]{0,700}addEventListener/.test(mjsSrc),
      'the toggle wires no listener of its own — one owner, reached through the bridge');
    t.assert(/window\.BriefingPanel\s*=/.test(mjsSrc), 'panel attaches to window.BriefingPanel');
    ['mount', 'unmount', 'refresh', 'getContent'].forEach((k) => {
      t.assert(new RegExp(k + ':').test(mjsSrc), 'panel contract exposes ' + k);
    });
    // ONE resolver: both call sites must go through _brTripDialerCardHtml.
    const resolverCalls = (mjsSrc.match(/_brTripDialerCardHtml\(/g) || []).length;
    t.assert(resolverCalls >= 3, 'renderer resolver defined + called by mount and refresh (' + resolverCalls + ' refs)');
    t.assert(!/var fresh = _brTripDialerCompanionHtml\(/.test(mjsSrc),
      'the live refresh no longer calls the local fallback directly (D2)');
    t.assert(/var tripDialerHtml = !tripDialerOn \? '' : _brTripDialerCardHtml\(draft\)/.test(mjsSrc),
      'the initial mount resolves its renderer through the same helper (D2)');
    // No inline handler on the fallback card root (D8).
    const fallbackRoot = mjsSrc.match(/<div class="br-card br-card--tripprep br-clickable"[^>]*>/);
    t.assert(fallbackRoot && fallbackRoot[0].indexOf('onclick=') === -1,
      'the host fallback card carries no inline onclick (D8)');
    t.assert(fallbackRoot && /role="button"/.test(fallbackRoot[0]) && /tabindex="0"/.test(fallbackRoot[0]),
      'the host fallback card is keyboard reachable (role=button + tabindex)');
  });

  await tester.group('Live refresh renders through the SAME renderer as the mount (D2)', (t) => {
    const renderer = canonicalRenderer();
    const sb = buildSandbox({ companionRenderer: renderer });
    const slot = buildMockSlot(sb.window);
    t.assert(sb.window.BriefingPanel, 'panel bridge present in sandbox');

    sb.window.BriefingPanel.mount(slot, {});
    t.assert(renderer.calls.render === 1 && renderer.calls.collect === 1,
      'mount used the canonical renderer (collect → render)');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1, 'mounted card is the canonical component output');

    // First live-sync event: the historic defect re-rendered with the local
    // fallback here, silently changing markup + readiness math mid-session.
    sb._fireWindow('trip:changed', {});
    t.assert(renderer.calls.render === 2,
      'live refresh used the canonical renderer again (render calls: ' + renderer.calls.render + ')');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1,
      'card stays on the canonical renderer after the live refresh');
    t.assert(slot._innerHTML.indexOf('onclick=') === -1,
      'refreshed card never introduces an inline handler');
  });

  await tester.group('Setting an emergency contact refreshes the Trip Prep card', (t) => {
    // A renderer that honours the REAL contract the canonical card has: the
    // SOS pillar reads `td_user_profile.emergencyName/emergencyPhone` on every
    // render. That is what makes this test behavioural rather than a call-count
    // check — if the refresh does not happen, the blocker is still on screen.
    const store = {};
    const holder = {}; // the sandbox copies its storage, so read through the window
    const sosRenderer = {
      render() {
        let has = false;
        try {
          const raw = holder.win ? holder.win.localStorage.getItem('td_user_profile') : null;
          if (raw) {
            const p = JSON.parse(raw) || {};
            has = !!(String(p.emergencyName || '').trim() || String(p.emergencyPhone || '').trim());
          }
        } catch (_) { /* treat as unset */ }
        return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1" ' + CANONICAL_MARK + '>' +
          (has
            ? '<div class="br-tp-val">Maria</div>'
            : '<button type="button" class="br-tp-blocker br-tp-blocker--action" data-br-trail-action="trail-sos">No emergency contact</button>') +
          '</div>';
      },
      collect() { return {}; },
    };
    const sb = buildSandbox({ companionRenderer: sosRenderer, storage: store });
    holder.win = sb.window;
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});

    t.assert(slot._innerHTML.indexOf('No emergency contact') !== -1,
      'precondition: with no contact the card shows the SOS blocker');

    // What ProfilePanel does on a same-tab save: write the key, then announce.
    // The `storage` event is deliberately NOT fired — it never fires in the
    // tab that wrote, which is the whole reason the card went stale.
    sb.window.localStorage.setItem('td_user_profile',
      JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }));
    sb._fireWindow('td:user-profile-changed', {});

    t.assert(slot._innerHTML.indexOf('No emergency contact') === -1,
      'the SOS blocker is gone after the contact is saved');
    t.assert(slot._innerHTML.indexOf('Maria') !== -1,
      'the card now shows the contact it read back out of storage');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1,
      'the refresh went through the canonical renderer, not a local fallback');
  });

  await tester.group('Changing the trip start refreshes the Trip Prep card', (t) => {
    // User report: "I updated the start trip time but the trip dialer and
    // companion is not updated." The card renders the draft's departure on
    // every render, so this assertion is on the copy the user reads — if the
    // refresh does not happen the stale departure is still on screen.
    const holder = {};
    const departsRenderer = {
      render() {
        let departs = '';
        try {
          const raw = holder.win ? holder.win.localStorage.getItem('td_shell_designer_draft') : null;
          if (raw) departs = String((JSON.parse(raw) || {}).startDate || '');
        } catch (_) { /* treat as unset */ }
        return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1" ' + CANONICAL_MARK + '>'
          + '<span class="br-card-sub">Departs ' + departs + '</span></div>';
      },
      collect() { return {}; },
    };
    const sb = buildSandbox({
      companionRenderer: departsRenderer,
      storage: { td_shell_designer_draft: JSON.stringify({ origin: 'Boulder', startDate: '2099-05-01T07:00' }) },
    });
    holder.win = sb.window;
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});
    t.assert(slot._innerHTML.indexOf('Departs 2099-05-01T07:00') !== -1,
      'precondition: the card shows the stored departure');

    // What a start writer does on a same-tab edit: write the draft, then
    // announce. `storage` is deliberately NOT fired — it never reaches the
    // tab that wrote, which is the whole reason the card went stale.
    sb.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Boulder', startDate: '2099-05-02T06:30' }));
    sb._fireWindow('at:draft_saved', {});

    t.assert(slot._innerHTML.indexOf('Departs 2099-05-02T06:30') !== -1,
      'the card re-reads the draft and shows the new departure');
    t.assert(slot._innerHTML.indexOf('2099-05-01T07:00') === -1,
      'the stale departure is gone');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1,
      'the refresh went through the canonical renderer, not a local fallback');
  });

  await tester.group('Activation is delegated so it survives the node swap (D2)', (t) => {
    const renderer = canonicalRenderer();
    const sb = buildSandbox({ companionRenderer: renderer });
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});

    // Card node is replaced by the refresh — a node-bound listener would now
    // point at a detached element and keyboard activation would be dead.
    sb._fireWindow('trip:changed', {});
    t.assert(sb._opened.length === 0, 'refresh alone does not activate the panel');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep']) });
    t.assert(sb._opened.length === 1 && sb._opened[0][0] === 'full' && sb._opened[0][1] === 'TripDialer',
      'click inside the card after the swap opens the full Trip Dialer panel');

    slot.fire('keydown', { type: 'keydown', key: 'Enter', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 2, 'Enter on the card opens the panel (keyboard survives the refresh)');

    slot.fire('keydown', { type: 'keydown', key: ' ', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 3, 'Space on the card opens the panel');

    slot.fire('keydown', { type: 'keydown', key: 'Tab', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 3, 'non-activation keys are ignored');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep', '.br-card-toggle']) });
    t.assert(sb._opened.length === 3, 'the ▾ collapse toggle does not activate the card');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--conditions']) });
    t.assert(sb._opened.length === 3, 'clicks elsewhere in the briefing are not the card\'s business');
  });

  await tester.group('Pre-bridge fallback still renders and stays keyboard reachable', (t) => {
    const sb = buildSandbox({});
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});
    t.assert(slot._innerHTML.indexOf('br-card--tripprep') !== -1, 'fallback card renders without the canonical bridge');
    t.assert(slot._innerHTML.indexOf('data-renderer="canonical"') === -1, 'fallback output is not the canonical stub');
    t.assert(slot._innerHTML.indexOf('data-trip-dialer-companion="1"') !== -1,
      'fallback card carries the same activation hook as the canonical card');
    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep']) });
    t.assert(sb._opened.length === 1, 'fallback card activates through the delegated listener too');
  });

  await tester.group('Host fallback renders localized copy in both locales (D6)', (t) => {
    // Same canonical keys the component resolves — the host's pre-bridge
    // fallback used to render English for `es` users on a surface whose
    // canonical renderer is translated.
    const dict = {
      'dashboard.widget.tripDialer.title': { en: 'Trip Dialer - Assistant', es: 'Sintonizador de Viaje - Asistente' },
      'dashboard.widget.tripDialerCompanion.cellDeparts': { en: 'Departs', es: 'Sale' },
      'dashboard.widget.tripDialerCompanion.radarRoute': { en: 'Route', es: 'Ruta' },
      'dashboard.widget.tripDialerCompanion.radarAria': { en: '{n}-pillar readiness summary', es: 'Resumen de {n} pilares' },
      'dashboard.widget.tripDialerCompanion.pillarRoute': { en: 'Start date passed — update it', es: 'La fecha de salida ya pasó' },
    };
    const esSb = buildSandbox({ i18nDict: dict, storage: { td_locale: 'es' } });
    const esSlot = buildMockSlot(esSb.window);
    esSb.window.BriefingPanel.mount(esSlot, {});
    t.assert(esSlot._innerHTML.indexOf('Sintonizador de Viaje') !== -1, 'es → card title localized');
    t.assert(esSlot._innerHTML.indexOf('Sale</span>') !== -1, 'es → Departs cell label localized');
    t.assert(esSlot._innerHTML.indexOf('Resumen de 5 pilares') !== -1, 'es → radar aria-label localized');
    t.assert(esSlot._innerHTML.indexOf('>Departs<') === -1, 'es → no English leakage');

    const enSb = buildSandbox({ i18nDict: dict, storage: { td_locale: 'en' } });
    const enSlot = buildMockSlot(enSb.window);
    enSb.window.BriefingPanel.mount(enSlot, {});
    t.assert(enSlot._innerHTML.indexOf('Trip Dialer') !== -1, 'en → card title from the same dict');
    t.assert(enSlot._innerHTML.indexOf('Departs</span>') !== -1, 'en → Departs cell label');

    // No dict at all → the English fallbacks baked into the call sites, never
    // raw keys.
    const nonSb = buildSandbox({});
    const nonSlot = buildMockSlot(nonSb.window);
    nonSb.window.BriefingPanel.mount(nonSlot, {});
    t.assert(nonSlot._innerHTML.indexOf('Trip Dialer') !== -1, 'no dict → English fallback title');
    t.assert(nonSlot._innerHTML.indexOf('dashboard.widget.tripDialerCompanion') === -1,
      'no dict → raw keys never leak into the DOM');
  });

  // The Route Map card is RETIRED (user request): the Active Trip workspace's
  // route surface is the Focus-grid Trip Route widget, so the briefing no
  // longer renders a second, static route preview. Pinned as an inverse
  // contract: no draft, no bridge and no locale may resurrect the card, its
  // mini-map, its "Full map →" action or its i18n keys.
  // The Trip Prep card's collapse goes through the shared owner, and the two
  // are NOT equivalent. The private copy that used to live here never persisted,
  // so collapsing the card was undone by the very next `_brRefreshTripDialerCard`
  // — which re-renders on every trip, gear or confirm signal — and by any
  // re-mount. The user collapsed it, the app agreed, and the next heartbeat
  // sprang it back open.
  //
  // Every assertion runs the panel's OWN `_brWireTripDialerToggle` against the
  // REAL bridge (the sandbox loads js/card-toggle.mjs's source), so this cannot
  // pass against a stand-in that happens to behave the way the test expects.
  await tester.group('Trip Prep collapse goes through the shared owner, and persists', (t) => {
    const sb = buildSandbox();

    t.assert(!!sb.window.CardToggle && typeof sb.window.CardToggle.wireCardToggle === 'function',
      'the real owner published its bridge for this inlined panel');

    // The card as the toggle sees it: a head + separator that must stay visible,
    // and the three regions that collapse away.
    function prepCard() {
      const btn = {
        textContent: '', _attrs: {}, _handlers: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(t2, fn) { this._handlers[t2] = fn; },
      };
      const mk = (cls) => ({
        cls: cls, style: {},
        classList: { contains: (c) => cls.split(' ').indexOf(c) !== -1 },
        matches: (sel) => String(sel).split(',')
          .some((p) => p.trim() && cls.split(' ').indexOf(p.trim().replace(/^\./, '')) !== -1),
      });
      const head = mk('br-card-head');
      const sep = mk('br-card-sep');
      const body = ['br-tp-pill', 'br-micro-radar', 'br-tp-grid'].map(mk);
      const headWithBtn = { style: {}, classList: head.classList, matches: head.matches, contains: (n) => n === btn };
      const children = [headWithBtn, sep].concat(body);
      const card = { children: children, querySelector: (s) => (s === '.br-card-toggle' ? btn : null) };
      return { card: card, btn: btn, head: headWithBtn, sep: sep, body: body };
    }

    const slotFor = (f) => ({
      querySelector: (s) => {
        if (s === '.br-card--tripprep') return f.card;
        if (s === '.br-card--tripprep .br-card-toggle') return f.btn;
        return null;
      },
    });

    const f = prepCard();
    t.assert(vm.runInContext('_brWireTripDialerToggle(__slot)', Object.assign(sb, { __slot: slotFor(f) })) === true,
      "the panel's own wiring call reaches the shared owner");

    t.assert(f.btn.getAttribute('aria-expanded') === 'true' && f.btn.textContent === '\u25BE',
      'a MISSING key means EXPANDED — the card never opens onto a collapsed state');
    t.assert(f.body.every((c) => !c.style.display),
      'and it starts fully expanded: nothing is hidden at rest');

    f.btn._handlers.click({ stopPropagation() {} });
    t.assert(f.btn.getAttribute('aria-expanded') === 'false' && f.btn.textContent === '\u25B8',
      'clicking collapses: aria-expanded and the \u25BE/\u25B8 glyph both flip');
    t.assert(!f.head.style.display && !f.sep.style.display,
      'the head AND the separator stay visible — otherwise the card collapses whole and cannot be reopened');
    t.assert(f.body.every((c) => c.style.display === 'none'),
      'the pill, radar and cells all hide while collapsed');

    // The half the private copy could not do at all.
    t.assert(sb.window.localStorage.getItem('td_trip_dialer_companion_expanded') === '0',
      "the collapsed state PERSISTS under the card's own td_*_expanded key");

    // Re-render, exactly as _brRefreshTripDialerCard does on the next signal.
    const f2 = prepCard();
    vm.runInContext('_brWireTripDialerToggle(__slot)', Object.assign(sb, { __slot: slotFor(f2) }));
    t.assert(f2.btn.getAttribute('aria-expanded') === 'false' && f2.btn.textContent === '\u25B8'
      && f2.body.every((c) => c.style.display === 'none'),
      'a re-rendered card RE-APPLIES the stored collapse — the signal-driven refresh cannot spring it open');

    // Re-expanding must persist too, or the card is stuck collapsed forever.
    f2.btn._handlers.click({ stopPropagation() {} });
    t.assert(sb.window.localStorage.getItem('td_trip_dialer_companion_expanded') === '1'
      && f2.btn.getAttribute('aria-expanded') === 'true'
      && f2.body.every((c) => !c.style.display),
      're-expanding persists too, and every region comes back');

    // A bridge-less page must not throw: the toggle stays unwired, the card still
    // renders. `audit:include-order` measures evaluation-time reads, so this is
    // the call-time half of the same contract.
    const bare = buildSandbox();
    delete bare.window.CardToggle;
    const f3 = prepCard();
    let threw = false;
    try { vm.runInContext('_brWireTripDialerToggle(__slot)', Object.assign(bare, { __slot: slotFor(f3) })); }
    catch (_) { threw = true; }
    t.assert(!threw, 'an absent bridge leaves the toggle unwired instead of throwing');

    // Its OWN key: the companion is a BRIEFING surface, and sharing state with the
    // Active Trip's td_atf_* cards would collapse one when the other is collapsed.
    const keys = (mjsSrc.match(/td_[a-z_]*expanded/gi) || []).join(',');
    t.assert(keys.indexOf('td_atf_') === -1,
      'the companion never shares a key with an Active Trip card (saw: ' + keys + ')');
  });

  // The re-render must NOT restore the collapse by CLICKING the toggle. It used
  // to: the panel read the old button's aria-expanded and clicked the new one,
  // working around a copy that had no key. With the shared owner the key does
  // that job, so the click inverted a state that was already correct and the card
  // sprang open on every signal — a workaround outliving the capability it was
  // written for. Assert the mechanism is ABSENT, because a behavioural
  // "collapse survives" assertion here passes against either implementation.
  await tester.group('the refresh does not restore the collapse by hand', (t) => {
    t.assert(!/wasExpanded/.test(mjsSrc),
      'the manual "wasExpanded" restore is gone — it fought the shared owner\'s key');
    const refresh = /function _brRefreshTripDialerCard[\s\S]*?\n}/.exec(mjsSrc);
    t.assert(!!refresh && !/\.click\(\)/.test(refresh[0]),
      '_brRefreshTripDialerCard clicks nothing: the owner re-applies the stored state to the new button');
    // …and the re-wire the refresh depends on must still be there, or the card
    // would come back BOTH expanded and unbound.
    t.assert(/_brRefreshTripDialerCard[\s\S]{0,400}_brWireTripDialerToggle\(slotEl\)/.test(mjsSrc),
      'the refresh still re-wires after replacing the markup');
  });

  await tester.group('Route Map card: retired from the briefing', (t) => {
    const routeUi = {
      findSavedRoute: () => ({ id: 'r1', waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -2 }] }),
      computeRouteStats: () => ({ dist: 14.2, ascent: 820, descent: 600, duration: 5400, count: 2, legs: [] }),
      orderedTripPoints: () => [{ lat: 40, lon: -3 }, { lat: 41, lon: -2 }],
      projectRouteSvg: () => ({ pathD: 'M6.00 34.00 L94.00 6.00', start: { x: 6, y: 34 }, end: { x: 94, y: 6 }, empty: false }),
      fmtRouteDist: (km) => km.toFixed(1) + ' km',
      fmtDuration: () => '1h 30m',
    };
    const draft = JSON.stringify({ origin: 'Madrid', destination: 'Segovia', routeId: 'r1' });
    const dict = {
      'briefing.routeMap.title': { en: 'Route Map', es: 'Mapa de ruta' },
      'briefing.routeMap.open': { en: 'Full map →', es: 'Mapa completo →' },
    };
    const full = buildSandbox({
      i18nDict: dict,
      storage: { td_locale: 'en', td_shell_designer_draft: draft },
      winExtras: { RouteUiHelpers: routeUi },
    });
    const fullSlot = buildMockSlot(full.window);
    full.window.BriefingPanel.mount(fullSlot, {});
    const html = fullSlot._innerHTML;
    ['br-card--route', 'br-route-mini', 'br-route-svg', 'br-route-path', 'br-route-node',
      'br-route-from', 'br-route-to', 'br-route-line', 'br-route-arrow'].forEach((cls) => {
      t.assert(html.indexOf(cls) === -1, 'no ' + cls + ' markup in the briefing');
    });
    t.assert(html.indexOf('Route Map') === -1 && html.indexOf('Full map') === -1,
      'neither the card title nor its Full map action renders');
    t.assert(html.indexOf('briefing.routeMap') === -1, 'no route-card i18n key is looked up');
    // The Spanish locale is not a back door either.
    const es = buildSandbox({
      i18nDict: dict,
      storage: { td_locale: 'es', td_shell_designer_draft: draft },
      winExtras: { RouteUiHelpers: routeUi },
    });
    const esSlot = buildMockSlot(es.window);
    es.window.BriefingPanel.mount(esSlot, {});
    t.assert(esSlot._innerHTML.indexOf('Mapa de ruta') === -1
      && esSlot._innerHTML.indexOf('Mapa completo') === -1,
      'es → the card is absent there too');
    // The Conditions Preview slot (the card that replaced Start Conditions)
    // must survive the removal.
    t.assert(html.indexOf('data-conditions-preview') !== -1,
      'the Conditions Preview marker still renders');
  });

  // ─── The briefing's place readers go through the ONE owner ─────────────
  // The briefing used to answer "what do we CALL the start point" and "is
  // this a coordinate" with private copies: its own regex, and the raw
  // `origin` LABEL handed to the weather service. For a start point picked by
  // coordinates the label IS "38.9840,-3.9298", so the forecast was asked for
  // a coordinate string and the pillars fell back to placeholders. Both now
  // read through RouteUiHelpers (tripPlaceLabel / coordinatePair), so the
  // briefing, the designer and the Trip Dialer cannot disagree.
  await tester.group('Place names + coordinates: read through the shared owner', (t) => {
    // 1. The weather query asks for the NAME, not the label.
    const asked = [];
    const sb = buildSandbox({
      winExtras: {
        __tdWeatherService: {
          getWeatherData: function (origin) { asked.push(origin); return { days: [{ wind: 7 }] }; },
        },
      },
    });
    const named = vm.runInContext(
      '_brTripWeatherData(' + JSON.stringify({
        origin: '38.9840,-3.9298', originName: 'Toledo', originLat: 38.984, originLon: -3.9298,
      }) + ')', sb);
    t.assert(asked[0] === 'Toledo',
      'a coordinate-labelled origin is forecast as its NAME (asked: ' + JSON.stringify(asked[0]) + ')');
    t.assert(named && named.days && named.days[0].wind === 7, 'the forecast still comes back');

    // 2. A typed origin is asked for verbatim (no regression).
    asked.length = 0;
    vm.runInContext('_brTripWeatherData(' + JSON.stringify({ origin: 'Boulder' }) + ')', sb);
    t.assert(asked[0] === 'Boulder', 'a typed origin is asked for verbatim (got ' + JSON.stringify(asked[0]) + ')');

    // 3. Coordinates with NO name: the pair is the honest answer, so the
    //    forecast is asked for exactly that and nothing is invented.
    asked.length = 0;
    vm.runInContext('_brTripWeatherData(' + JSON.stringify({
      origin: '38.9840,-3.9298', originLat: 38.984, originLon: -3.9298,
    }) + ')', sb);
    t.assert(asked[0] === '38.9840,-3.9298',
      'a nameless coordinate origin is asked for as coordinates, not blanked (got ' + JSON.stringify(asked[0]) + ')');

    // 4. The coordinate read prefers the numeric fields, then the picker's
    //    object entry, then a coordinate LABEL — and never loses the home
    //    fallback. `originObj` was skipped before, so a draft carrying only
    //    the object entry resolved to the HOME base: the wrong place.
    const home = { lat: 40, lon: -3 };
    function coordsFor(draft) {
      const storage = { user_location_coords: JSON.stringify(home) };
      if (draft) storage.td_shell_designer_draft = JSON.stringify(draft);
      const s = buildSandbox({ storage: storage });
      return JSON.stringify(vm.runInContext('_brReadCoords()', s));
    }
    t.assert(coordsFor({ origin: 'Madrid', originLat: 41, originLon: -4 }) === JSON.stringify({ lat: 41, lon: -4 }),
      'explicit originLat/originLon win');
    t.assert(coordsFor({ origin: 'Madrid', originObj: { lat: 42, lon: -5 } }) === JSON.stringify({ lat: 42, lon: -5 }),
      'the picker object entry resolves (it was skipped before)');
    t.assert(coordsFor({ origin: '38.9840,-3.9298' }) === JSON.stringify({ lat: 38.984, lon: -3.9298 }),
      'a coordinate LABEL still parses (shared parser)');
    t.assert(coordsFor({ origin: 'Madrid' }) === JSON.stringify(home),
      'a named origin with no coordinates falls back to the home base');
    t.assert(coordsFor(null) === JSON.stringify(home),
      'no draft at all falls back to the home base');

    // 5. One owner, no private copy: the panel must not carry its own
    //    coordinate regex any more (it is how the two drifted apart).
    const panelReads = mjsSrc.match(/match\(\/\^\(-\?\\d/g) || [];
    t.assert(panelReads.length === 0,
      'BriefingPanel.mjs carries no private coordinate-pair regex (found ' + panelReads.length + ')');
    t.assert(/_brPlaceSeams\(\)/.test(mjsSrc) && /tripPlaceLabel/.test(mjsSrc),
      'the briefing resolves its place seams through the shared owner');
  });

  // ── Trip Prep cells are TWO lines: label + one value (user request) ────
  // Measured in Chromium against the reported markup: with the old 2-line
  // clamp the Window value wrapped and the 2-column row went RAGGED — the
  // Window cell 62px against its neighbour's 47px, so the values sat on
  // different baselines. One value line makes every cell 60px.
  //
  // The full text is not discarded by the ellipsis: each value carries a
  // `title` with the same escaped string, so a truncated window is still
  // readable on hover.
  // The on-trail next-stop row is TWO lines (user request 2026-12-04: "reduce
  // the height of this, too much unnecessary wasted height"): the stop and its
  // check-in share a line, and only the nearby places take one of their own.
  await tester.group('On-trail next row: name + check-in share one line', (t) => {
    const rule = (sel, src) => {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(esc + '\\s*\\{([^}]*)\\}').exec(src);
      return m ? m[1] : '';
    };
    const row = rule('.br-ot-nextrow', cssSrc);
    const main = rule('.br-ot-nextmain', cssSrc);
    const foot = rule('.br-ot-nextfoot', cssSrc);
    const pois = rule('.br-ot-pois', cssSrc);
    t.assert(/display:\s*grid/.test(row) && /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/.test(row),
      'the row is a two-column grid (got "' + row + '")');
    t.assert(/grid-column:\s*1/.test(main) && /grid-column:\s*2/.test(foot),
      'the stop takes the first column and the check-in the second');
    t.assert(/grid-column:\s*1\s*\/\s*-1/.test(pois),
      'and the nearby places span both columns under them');
    t.assert(!/br-ot-nextstate/.test(cssSrc), 'the removed state chip has no rules left');
  });

  await tester.group('Trip Prep grid: every cell is label + ONE value line', (t) => {
    // Declaration block of one rule, comments included: the comment inside
    // .br-tp-cell is part of the contract (it records WHY min-height is
    // stated), so it is deliberately not stripped.
    const rule = (sel, src) => {
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(esc + '\\s*\\{([^}]*)\\}').exec(src);
      return m ? m[1] : '';
    };
    const val = rule('.br-tp-val', cssSrc);
    const cell = rule('.br-tp-cell', cssSrc);

    t.assert(val !== '' && cell !== '',
      'precondition: both .br-tp-val and .br-tp-cell rules were found in the panel CSS');
    t.assert(/white-space:\s*nowrap/.test(val),
      'the value is one line (nowrap) — a wrapped value made the cell 3 lines tall');
    t.assert(/text-overflow:\s*ellipsis/.test(val) && /overflow:\s*hidden/.test(val),
      'the overflow ellipsizes rather than spilling');
    t.assert(!/-webkit-line-clamp/.test(val) && !/display:\s*-webkit-box/.test(val),
      'the 2-line -webkit-box clamp is gone (it is what let the value wrap)');
    t.assert(/min-height:\s*\d/.test(cell),
      'the cell states a min-height, so cells in a row match even when a value is empty');
    t.assert(/justify-content:\s*center/.test(cell),
      'the cell centres its two lines, so an empty value does not shift the label');

    // Both renderers: the legacy GAS include and the canonical ESM card, which
    // are documented as the two known copies of this markup.
    //
    // The canonical card grew a FIFTH `.br-tp-val`: the on-trail cells share one
    // helper (trailCell) that renders the same label+value shape, so the
    // ellipsis contract applies to them exactly as it did to the prep
    // cells. The count is stated per renderer; the invariant that matters is
    // unchanged: NO value renders without its title.
    // Crew cell is hidden from the Trip Prep grid (Departs, Window, Pace, Gear).
    for (const [name, src, expected] of [
      ['BriefingPanel.mjs', mjsSrc, 4],
      ['TripDialerCompanionCard.mjs', companionSrc, 4],
    ]) {
      const cells = src.match(/<strong class="br-tp-val"/g) || [];
      const titles = src.match(/<strong class="br-tp-val" title="/g) || [];
      t.assert(cells.length === expected, name + ': all ' + expected
        + ' Trip Prep value cells render a value (' + cells.length + ')');
      t.assert(titles.length === cells.length,
        name + ': every value carries a title, so the ellipsis loses no text ('
        + titles.length + '/' + cells.length + ')');
    }
    // The title must be the SAME escaped value as the text, not a second
    // formatting path that could drift from what the cell shows.
    t.assert(/<strong class="br-tp-val" title="' \+ _brEsc\(tripWindow\) \+ '">' \+ _brEsc\(tripWindow\)/.test(mjsSrc),
      'the Window title is the same escaped value as its text (one source, no drift)');
  });

  // ── The briefing's LOCAL fallback renderer: same questions as the card ──
  // `_brTripDialerReadiness` is a hand-written second copy of the card's
  // verdict, used whenever the canonical bridge is absent. It used to compute
  // weatherNeedsReview / gearNeedsConfirm, hand them to the card, and then NOT
  // apply them to its own predicates — so the fallback scored a trip HIGHER
  // than the card beside it (a MED advisory awaiting the briefing read "done",
  // a ticked-but-unconfirmed pack read "done").
  //
  // The word "Ready" is the same defect here as in the card (user report: 60%
  // Ready with a serious hazard still to acknowledge): the arithmetic is
  // right — 3 of 5 pillars clear IS 60% — but the word claims something the
  // score does not mean. Both copies now say the outstanding count instead, so
  // the fallback and the bridge cannot tell two different stories.
  await tester.group('Local fallback verdict: applies the two confirmations, and never says "Ready" while pending', (t) => {
    const draft = { origin: 'Trailhead', startDate: '2099-05-01T07:00' };
    // A loaded forecast with a LIGHT wind, a packed AND confirmed pack, an
    // emergency contact and a route ⇒ every pillar but weather is clear.
    function readySb(winExtras) {
      return buildSandbox(Object.assign({
        storage: {
          td_gear_checklist: JSON.stringify({ Tent: true, Bag: true }),
          td_user_profile: JSON.stringify({ emergencyName: 'Alex' }),
        },
        winExtras: Object.assign({
          __tdWeatherService: { getWeatherData: function () { return { days: [{ wind: 7 }] }; } },
        }, winExtras || {}),
      }));
    }
    const DRAFT = JSON.stringify(draft);
    const verdict = (sb) => vm.runInContext(
      'JSON.stringify(_brTripDialerReadiness(' + DRAFT + ', { packed: 2, total: 2 }))', sb);
    const pillHtml = (sb) => vm.runInContext(
      '_brTripDialerCompanionHtml(' + DRAFT + ')', sb);

    // 1. Precondition: with nothing outstanding the fallback reads 100%.
    const clear = readySb({ atWeatherStepSatisfied: () => true, atGearPackPending: () => false });
    const clearV = JSON.parse(verdict(clear));
    t.assert(clearV.pct === 100 && clearV.pending === 0 && clearV.total === 5,
      'precondition: a fully clear trip is 100% with nothing pending (got ' + JSON.stringify(clearV) + ')');
    t.assert(pillHtml(clear).indexOf('100% Ready') !== -1,
      'a fully clear trip still reads 100% Ready');
    // The readiness pill rides the card HEAD, immediately LEFT of the ▾ toggle
    // (user request 2026-11-23: "move 100% Ready here … to the left of the
    // toggle"), not the top of the body beneath the divider — and it stays
    // readable while the body is collapsed, because the head is a kept child.
    const clearHtml = pillHtml(clear);
    const clearCardAt = clearHtml.indexOf('br-card--tripprep');
    const clearHeadAt = clearHtml.indexOf('br-card-head', clearCardAt);
    const clearHead = clearHtml.slice(clearHeadAt, clearHtml.indexOf('br-card-sep', clearHeadAt));
    t.assert(clearHead.indexOf('br-tp-pill success') !== -1,
      'the readiness pill sits inside the card head (head: ' + clearHead.slice(0, 160) + ')');
    t.assert(clearHead.indexOf('br-tp-pill success') < clearHead.indexOf('br-card-toggle'),
      'and to the LEFT of the collapse toggle');
    t.assert((clearHtml.match(/br-tp-pill /g) || []).length === 1,
      'exactly one pill — moving it must not leave a copy in the body');

    // 2. The reported state: a loaded forecast whose advisories are NOT yet
    //    reviewed. The fallback used to score the weather pillar green here.
    const unreviewed = readySb({ atWeatherStepSatisfied: () => false, atGearPackPending: () => false });
    const uV = JSON.parse(verdict(unreviewed));
    t.assert(uV.pct === 80, 'an unreviewed forecast is not a done pillar (pct: ' + uV.pct + ')');
    t.assert(uV.blocker && uV.blocker.key === 'weather',
      'the blocker is the weather pillar (got: ' + (uV.blocker && uV.blocker.key) + ')');
    const uHtml = pillHtml(unreviewed);
    t.assert(uHtml.indexOf('80% · 1 check to review') !== -1,
      'the fallback pill states the outstanding count');
    t.assert(uHtml.indexOf('% Ready') === -1,
      'a partial score is never labelled Ready in the fallback either');
    t.assert(uHtml.indexOf('br-tp-pill warn') !== -1,
      'the fallback pill is amber while work is outstanding');
    // The radar dot must agree with the verdict: a green Weather dot beside a
    // pill that says one thing is to review is the "two stories" defect.
    const dotFor = (html, name) => {
      const i = html.indexOf('>' + name + '<');
      if (i === -1) return null;
      const open = html.lastIndexOf('<div class="br-radar-pillar">', i);
      const m = /<span class="br-dot([^"]*)"><\/span>/.exec(html.slice(open, i));
      return m ? m[1] : null;
    };
    t.assert(/\bwarn\b/.test(dotFor(uHtml, 'Weather') || ''),
      'the weather dot stays amber while the briefing is unreviewed');
    t.assert(!/\bwarn\b/.test(dotFor(uHtml, 'Route') || ''),
      'the settled pillars stay green');
    // The blocker line names the outstanding REVIEW, not a vague "review the
    // forecast" — the label rule is the same three-part one the card applies.
    t.assert(/Review the weather warnings/.test(uHtml),
      'the fallback blocker names the outstanding review');

    // 3. A ticked-but-UNCONFIRMED pack: packing is not confirming.
    const unconfirmed = readySb({ atWeatherStepSatisfied: () => true, atGearPackPending: () => true });
    const cV = JSON.parse(verdict(unconfirmed));
    t.assert(cV.blocker && cV.blocker.key === 'gear',
      'a ticked but unconfirmed pack is not a done pillar (got: ' + (cV.blocker && cV.blocker.key) + ')');
    t.assert(/confirm the pack/.test(pillHtml(unconfirmed)),
      'the fallback blocker names the confirmation that is outstanding');

    // 3c. A CONFIRMED pack is settled even with a row left unticked (user
    //     report 2026-11: a signed-off 2-of-3 pack stayed the top blocker with
    //     a warn dot). The confirmation is the user's word, so readiness stops
    //     asking about the tick count; a MISSING confirmation still counts.
    const confirmedPartial = buildSandbox({
      storage: {
        td_gear_checklist: JSON.stringify({ Tent: true, Bag: true }),
        td_user_profile: JSON.stringify({ emergencyName: 'Alex' }),
      },
      winExtras: {
        __tdWeatherService: { getWeatherData: function () { return { days: [{ wind: 7 }] }; } },
        atWeatherStepSatisfied: () => true,
        atGearPackPending: () => false,
        atGearPackConfirmed: () => true,
      },
    });
    const partV = JSON.parse(vm.runInContext(
      'JSON.stringify(_brTripDialerReadiness(' + DRAFT + ', { packed: 2, total: 3 }))', confirmedPartial));
    t.assert(partV.blocker === null && partV.pending === 0,
      'a confirmed pack is not an outstanding pillar (blocker: ' + (partV.blocker && partV.blocker.key) + ')');

    const confirmedMissing = buildSandbox({
      storage: {
        td_gear_checklist: JSON.stringify({ Tent: true, Bag: true }),
        td_user_profile: JSON.stringify({ emergencyName: 'Alex' }),
      },
      winExtras: {
        __tdWeatherService: { getWeatherData: function () { return { days: [{ wind: 7 }] }; } },
        atWeatherStepSatisfied: () => true,
        atGearPackPending: () => true,
        atGearPackConfirmed: () => false,
      },
    });
    const missV = JSON.parse(vm.runInContext(
      'JSON.stringify(_brTripDialerReadiness(' + DRAFT + ', { packed: 2, total: 3 }))', confirmedMissing));
    t.assert(missV.blocker && missV.blocker.key === 'gear',
      'the same 2-of-3 pack without a confirmation is still the gear blocker');

    // 3b. A RED hazard is a different KIND of blocker (user request): the
    //     trip is fine to plan and not fine to leave, so the line escalates
    //     while every other outstanding pillar stays amber. The severity
    //     rides the PILLAR, so the fallback renderer and the canonical card
    //     read one answer instead of each re-deriving hazardsNeedAck.
    const hazard = readySb({ atHazardsNeedAcknowledgement: () => true });
    const hV = JSON.parse(verdict(hazard));
    t.assert(hV.blocker && hV.blocker.key === 'weather' && /Review serious hazards/.test(hV.blocker.label),
      'a red hazard is the blocker (got: ' + JSON.stringify(hV.blocker) + ')');
    t.assert(hV.blocker.critical === true, 'the hazard pillar carries the severity');
    const hHtml = pillHtml(hazard);
    // The hazard blocker is a CONTROL (it opens the footer's warnings row), so
    // it carries the action class too; RED is what is asserted here.
    t.assert(/class="br-tp-blocker br-tp-blocker--action critical"/.test(hHtml),
      'the blocker line is RED for a serious hazard');
    t.assert(/class="br-tp-blocker br-tp-blocker--action critical"[^>]*>[\s\S]*Review serious hazards/.test(hHtml),
      'the red line is the one naming the hazards');
    // Every other blocker stays amber — a red line must mean "serious".
    const uV2 = JSON.parse(verdict(unreviewed));
    t.assert(uV2.blocker.critical === false,
      'an unreviewed forecast carries no severity (the weather pillar states false, not critical)');
    t.assert(!/br-tp-blocker critical/.test(uHtml),
      'an unreviewed-forecast blocker stays amber');

    // 4. BOTH outstanding ⇒ the exact reported 60% state, and it must not read
    //    "Ready".
    const both = readySb({ atWeatherStepSatisfied: () => false, atGearPackPending: () => true });
    const bV = JSON.parse(verdict(both));
    t.assert(bV.pct === 60 && bV.pending === 2 && bV.total === 5,
      'both outstanding ⇒ 3 of 5 done, 2 to review (got ' + JSON.stringify(bV) + ')');
    const bHtml = pillHtml(both);
    t.assert(bHtml.indexOf('60% · 2 checks to review') !== -1, 'the reported state reads 60% · 2 checks to review');
    t.assert(bHtml.indexOf('60% Ready') === -1, 'the reported state is NOT labelled 60% Ready');
    t.assert(bHtml.indexOf('No blockers') === -1, 'the all-clear line is withheld');

    // 5. No AT view mounted ⇒ the two readers are absent, and the fallback
    //    degrades to "no invented blocker" rather than to "Ready".
    const detached = readySb({});
    const dV = JSON.parse(verdict(detached));
    t.assert(dV.pct === 100 && dV.pending === 0,
      'no AT view ⇒ the fallback invents no outstanding work');
    t.assert(pillHtml(detached).indexOf('100% Ready') !== -1,
      'and reads 100% Ready, matching the card with no readers either');

    // 6. A disabled plugin removes its pillar from BOTH halves — the pill's
    //    denominator and the radar dot set — so the count is the work that
    //    can actually be acted on.
    const offSb = buildSandbox({
      storage: {
        td_gear_checklist: JSON.stringify({ Tent: true }),
        td_user_profile: JSON.stringify({ emergencyName: 'Alex' }),
      },
      winExtras: {
        atWeatherStepSatisfied: () => false,
        atGearPackPending: () => false,
        __tdWeatherService: { getWeatherData: function () { return { days: [{ wind: 7 }] }; } },
      },
    });
    vm.runInContext('_isPluginEnabled = function (id) { return id !== "pitch"; }', offSb);
    const oV = JSON.parse(vm.runInContext(
      'JSON.stringify(_brTripDialerReadiness(' + DRAFT + ', { packed: 1, total: 1 }))', offSb));
    t.assert(oV.total === 4, 'the disabled pitch pillar leaves the denominator (got ' + oV.total + ')');
    t.assert(oV.pct === 75 && oV.pending === 1, '3 of 4 applicable pillars done, 1 to review');
    const oHtml = vm.runInContext('_brTripDialerCompanionHtml(' + DRAFT + ')', offSb);
    t.assert(oHtml.indexOf('75% · 1 check to review') !== -1, 'the pill count follows the applicable pillars');
    t.assert(oHtml.indexOf('>Pitch<') === -1, 'and the disabled pillar is not drawn as a radar dot');
    // 7. A DAY trip drops the pitch pillar from BOTH halves, for the same
    //    reason the disabled plugin does in case 6 — and unlike a disabled
    //    plugin, this is not a user setting the user can see. The rail already
    //    HIDES the Pitch Guide tab for a trip that does not camp, so the
    //    briefing fallback must not carry a campsite pillar for a quick day
    //    fastpack the user can never satisfy.
    //
    //    It reads the same canonical owner as every other surface
    //    (`__tdTripShapeFacts`), which buildSandbox defaults to an overnight
    //    trip; overriding it here is what makes this a DAY fixture.
    const daySb = readySb({ __tdTripShapeFacts: function () { return { shape: 'day', overnight: false, quick: true }; } });
    const dayV = JSON.parse(verdict(daySb));
    t.assert(dayV.total === 4,
      'a day trip leaves the pitch pillar out of the denominator (got ' + dayV.total + ')');
    t.assert(dayV.pct === 100 && dayV.pending === 0,
      'and the clear day trip is 4 of 4 — the overnight fixture it mirrors was 4 of 5 (got ' + JSON.stringify(dayV) + ')');
    t.assert(pillHtml(daySb).indexOf('>Pitch<') === -1,
      'no pitch radar dot is drawn for a day trip');
    // The radar's aria-label counts the pillars it DRAWS rather than asserting
    // a fixed five -- a screen reader must not be told about a pillar that is
    // not on screen (it already lied whenever the pitch plugin was off).
    t.assert(/aria-label="4-pillar readiness summary"/.test(pillHtml(daySb)),
      'and the day trip labels its four pillars (got: ' + (/aria-label="[^"]*"/.exec(pillHtml(daySb)) || [''])[0] + ')');
    t.assert(/aria-label="5-pillar readiness summary"/.test(pillHtml(clear)),
      'while the overnight fixture still labels five');
    t.assert(pillHtml(daySb).indexOf('>Route<') !== -1,
      'the other radar dots are untouched — this is a gate on PITCH, not on the trip');
    // ANCHOR for the three assertions above: the overnight fixture really does
    // carry the pillar and its dot, so their absence means something.
    t.assert(clearV.total === 5 && pillHtml(clear).indexOf('>Pitch<') !== -1,
      'precondition: the identical overnight fixture does draw the pitch dot');

    // 8. Fails CLOSED: a missing shape owner is not evidence that the trip
    //    camps. (buildSandbox always installs the seam, so it is removed here.)
    const noOwnerSb = readySb();
    noOwnerSb.window.__tdTripShapeFacts = undefined;
    const nV = JSON.parse(verdict(noOwnerSb));
    t.assert(nV.total === 4,
      'with no owner the shape is unknown, so the pitch pillar is withheld, not invented (got ' + nV.total + ')');
});

  await tester.group('Pitch cell: an overnight trip counts down to camp, a day trip draws none', (t) => {
    // Same rule as the canonical card (user request 2026-12-11): the fallback
    // renderer states how long until the timeline's next pitch fact — camp this
    // evening, or breaking camp this morning — instead of a bare clock.
    const TTA = {
      computeSunTimes: function () { return { sunrise: 6 * 60 + 40, sunset: 20 * 60 + 14 }; },
      recommendedCamp: function () { return '8:14 PM'; },
      recommendedDepart: function () { return { time: '7:10 AM', iso: '07:10' }; },
      parseTimeToMinutes: function (txt) {
        const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(txt || '').trim());
        if (!m) return null;
        let h = Number(m[1]);
        if (/pm/i.test(m[3] || '') && h < 12) h += 12;
        return h * 60 + Number(m[2]);
      },
    };
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    // The trip starts TODAY, so "tonight's camp" (or this morning's break, when
    // the suite runs after the recommended hour) is a real milestone of it.
    const todayDraft = JSON.stringify({
      origin: 'Trailhead', destination: 'Estes Park',
      startDate: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T07:00',
    });

    const overnightSb = buildSandbox({ winExtras: { TripTimeAdvisor: TTA } });
    const overnightHtml = vm.runInContext('_brTripDialerCompanionHtml(' + todayDraft + ')', overnightSb);
    t.assert(overnightHtml.indexOf('Pitch camp') !== -1 || overnightHtml.indexOf('Break camp') !== -1,
      'an overnight trip draws the pitch cell');
    t.assert(/\u00b7 (in \d|Now)/.test(overnightHtml),
      'and it states how long there is until it, not just the clock');

    const daySb = buildSandbox({
      winExtras: {
        TripTimeAdvisor: TTA,
        __tdTripShapeFacts: function () { return { shape: 'day', overnight: false, quick: true }; },
      },
    });
    const dayHtml = vm.runInContext('_brTripDialerCompanionHtml(' + todayDraft + ')', daySb);
    t.assert(dayHtml.indexOf('Pitch camp') === -1 && dayHtml.indexOf('Break camp') === -1,
      'a day trip has no campsite, so it has no pitch cell');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); }).catch((err) => {
  console.error('BriefingPanel.tests.js crashed:', err);
  process.exit(1);
});

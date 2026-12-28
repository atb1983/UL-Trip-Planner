'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');

let passed = 0;
let failed = 0;
function assert(condition, message) {
  if (condition) passed++;
  else { failed++; console.log('  ✗ ' + message); }
}

function makeNode(tag, withChildren) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(), children: [], attrs: {}, style: {},
    parentNode: null, isConnected: true, innerHTML: '',
    classList: { _set: new Set(), add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); }, contains(c) { return this._set.has(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) { this.children = this.children.filter((item) => item !== child); child.parentNode = null; child.isConnected = false; },
    addEventListener(type, fn) { this._events = this._events || {}; (this._events[type] = this._events[type] || []).push(fn); },
    focus() { this.focused = true; },
    querySelector(selector) {
      if (selector === '[data-gp-em-main]') return this.main;
      if (selector === '[data-gp-em-close]') return this.close;
      if (selector === '.gp-em-foot') return this.foot;
      // The dead-weight COMPANION's own controls, so the card's action can be
      // driven for real. A selector the harness cannot answer is a control the
      // suite cannot press — which is how a toast body shipped with a literal
      // "{n}" in it: nothing here could ever have clicked the button.
      if (selector === '[data-gp-dwc-tag-closet]') {
        if (String(this.innerHTML || '').indexOf('data-gp-dwc-tag-closet') === -1) return null;
        if (!this._dwcTag) this._dwcTag = makeNode('button', false);
        return this._dwcTag;
      }
      // The breakdown collapse controls, so the suite can PRESS them (the
      // collapse is chrome the user drives, not a stylesheet-only claim).
      if (selector === '[data-gp-em-side-collapse]') {
        if (String(this.innerHTML || '').indexOf('data-gp-em-side-collapse') === -1) return null;
        if (!this._sideCollapse) this._sideCollapse = makeNode('button', false);
        return this._sideCollapse;
      }
      if (selector === '[data-gp-em-side-expand]') {
        if (String(this.innerHTML || '').indexOf('data-gp-em-side-expand') === -1) return null;
        if (!this._sideExpand) this._sideExpand = makeNode('button', false);
        return this._sideExpand;
      }
      return null;
    },
    querySelectorAll() { return this.tabs || []; },
  };
  if (withChildren !== false) {
    node.main = makeNode('div', false); node.main.isConnected = true;
    node.close = makeNode('button', false); node.foot = makeNode('footer', false);
    node.appendChild(node.main); node.appendChild(node.foot); node.appendChild(node.close);
  }
  return node;
}

const body = makeNode('body', false);
body.ownerDocument = null;
const document = {
  body, documentElement: makeNode('html', false), head: makeNode('head', false),
  createElement(tag) { return makeNode(tag); },
  addEventListener() {}, removeEventListener() {},
};
body.ownerDocument = document;

const context = { document, console };
vm.createContext(context);
vm.runInContext(source, context);

const opens = [];
const renders = [];
const closes = [];
const controller = context.createGearPackEditModalController({
  header() { return { title: 'Gear Checklist', titleHtml: 'Gear Checklist', noteHtml: '', closeLabel: 'Close', breakdownLabel: 'Breakdown', segmentsHtml: '' }; },
  modeState() { return { edit: true, deadweight: true, summary: true, def: 'edit' }; },
  renderMode(session, mode, main) { renders.push({ mode, main }); },
  onContentChange() { renders.push({ refreshed: true }); },
  afterClose(session) { closes.push(session); },
  reroute(current, next) { opens.push({ rerouted: true, current, next }); return true; },
});

assert(controller.open({ slot: { id: 'card' }, props: { mode: 'checklist' }, opener: { id: 'open' } }) === true,
  'opens a modal session and mounts its host');
assert(controller.isOpen() === true && controller.session().slot.id === 'card',
  'records the active session and owner slot');
assert(controller.open({ slot: { id: 'other' } }) === true && opens.length === 1 && opens[0].rerouted === true,
  'routes a second open through the existing session instead of stacking modals');
assert(controller.close() === true && controller.isOpen() === false && closes.length === 1,
  'closes and clears the session through the adapter');
assert(controller.close() === false,
  'closing an already-closed session is a no-op');
assert(controller.open({ slot: { id: 'reopened' } }) === true && opens.length === 1,
  'a cleared session can open again');
assert(controller.clear() === undefined && controller.isOpen() === false,
  'clear forgets a session without invoking the close adapter');

const ownerSlot = { id: 'owner' };
assert(controller.open({ slot: ownerSlot }) === true
  && controller.close({ slot: { id: 'other' } }) === false
  && controller.isOpen() === true,
  'a different slot cannot tear down the open modal session');
assert(controller.close({ slot: ownerSlot }) === true && controller.isOpen() === false,
  'the source slot can tear down its modal session');

/* ── THE ✕ CLOSES BY ITSELF (user report: "the X button is no longer closing
   the gear checklist"). The delegated bubble handler on the overlay is not
   enough: an ancestor that stops propagation — the focus trap, the shell —
   leaves a ✕ that takes focus and does nothing. So the button carries its own
   capture-phase listener, and this asserts the control itself ends the
   session, not merely that a handler exists somewhere. */
const beforeClosePress = closes.length;
assert(controller.open({ slot: { id: 'close-slot' } }) === true,
  'opens a session so the ✕ can be pressed');
const closeHost = controller.element();
const closeHandlers = closeHost && closeHost.close && closeHost.close._events && closeHost.close._events.click;
assert(Array.isArray(closeHandlers) && closeHandlers.length === 1,
  'the ✕ carries its own click listener (the delegated path can be swallowed)');
if (Array.isArray(closeHandlers) && closeHandlers.length) {
  closeHandlers[0]({ stopPropagation() {} });
}
assert(controller.isOpen() === false && closes.length === beforeClosePress + 1,
  'and pressing the ✕ closes the dialog (got open=' + controller.isOpen() + ')');

const styleNode = makeNode('style', false);
const styleDoc = { head: { appendChild(node) { styleNode.id = node.id; styleNode.textContent = node.textContent; } }, createElement() { return makeNode('style', false); } };
assert(context.injectGearPackEditModalStyles(styleDoc) === true
  && styleNode.id === 'gp-edit-modal-styles'
  && styleNode.textContent.indexOf('.gp-em-dw-row') !== -1,
  'injects the modal stylesheet, including Dead Weight layout rules');

/* ── SUMMARY MODE (user request: "we need a 'summary' mode where we hide the
   gp-em-foot (the how to pack is not necessary, and the View summary buttons
   aren't necessary either)"). A finished trip is a CLOSED pack, so the dialog
   opens read-only: the write footer is not rendered and the tab is the summary
   one. The header's two REPORT buttons are dropped by the caller's own builder,
   which reads the same session flag this asserts. */
/* SUMMARY'S FOOTER IS VISIBLE (user request: it should offer the Load Map
   export too). It is the REVIEW footer — progress, Done, export — so the
   write-surface reason the old rule hid it no longer applies; only a footer
   the host never painted (`:empty`) stays hidden. */
assert(styleNode.textContent.indexOf('.gp-em--summary .gp-em-foot{display:none;}') === -1
  && styleNode.textContent.indexOf('.gp-em--summary .gp-em-foot:empty{display:none;}') !== -1,
  'the stylesheet shows the review footer in summary mode, and hides only an empty one');
assert(styleNode.textContent.indexOf('.gp-em[data-gp-em-mode="packmap"] .gp-em-side{display:none;}') !== -1,
  'the stylesheet drops the side column in How to Pack');
// Summary is a report too, and it already states the pack's weights: the
// weight/advisory column beside it describes a checklist that is not on screen
// (user request: "summary tab do not show the class=gp-em-side"). The grid
// collapses with it so the report gets the width the empty track would waste.
assert(styleNode.textContent.indexOf('.gp-em[data-gp-em-mode="summary"] .gp-em-side{display:none;}') !== -1
  && styleNode.textContent.indexOf('.gp-em[data-gp-em-mode="summary"] .gp-em-body{grid-template-columns:minmax(0,1fr);}') !== -1,
  'and in Summary, whose report needs the full width');
assert(controller.open({ slot: { id: 'summary-card' }, summary: true }) === true
  && controller.session().summary === true,
  'a summary session records the flag the header and the footer both read');
assert(controller.mode() === 'summary',
  'and it opens on the read-only tab, not on the writer\u2019s Edit Pack tab');
controller.close();
assert(controller.open({ slot: { id: 'live-card' } }) === true
  && controller.session().summary === false
  && controller.mode() === 'edit',
  'an ordinary open is NOT summary mode — the live checklist keeps its writers and its Edit Pack tab');
controller.close();

/* ── THE STAGE CAPTION FOLLOWS THE PACK (user report: "I packed everything but
   here it shows a stale data"). The strip is painted once, and `updateTabs`
   only flips classes/attributes on the controls it already holds — so the Edit
   Pack caption said "0 of 18 packed" over a full pack. `refresh()` is the path
   a checklist toggle already takes through the host's list-change channel; it
   now re-reads the captions and rewrites the spans' text. */
let journeyMeta = { edit: '0 of 18 packed' };
const metaController = context.createGearPackEditModalController({
  header() { return {}; },
  modeState() { return { edit: true, deadweight: true, summary: true, def: 'edit' }; },
  journeyMeta() { return journeyMeta; },
  renderMode() {},
  onContentChange() {},
});
assert(metaController.open({ slot: { id: 'meta-card' } }) === true,
  'opens a session whose strip carries captions');
const metaSpan = makeNode('span', false);
metaSpan.setAttribute('data-gp-em-meta', 'edit');
metaSpan.textContent = '0 of 18 packed';
metaController.element().tabs = [metaSpan];
journeyMeta = { edit: '18 of 18 packed' };
metaController.refresh();
assert(metaSpan.textContent === '18 of 18 packed',
  'a refresh re-reads the stage caption instead of keeping the value painted at open (got '
    + metaSpan.textContent + ')');
metaController.close();

/* ── THE CAPTION IS READ AGAIN AFTER THE FOOTER (user report 2026-11-22: the
   Edit Pack stage read "27 of 35 packed" over a checklist whose every row was
   unticked). The footer is where the LIST-SCOPED fraction is computed
   (`packListCounts` discovers the rows on screen), and it paints inside
   `onContentChange` — so a caption asked for before that call states whatever
   the host had left over (the pack's whole universe, on a fresh open). One
   refresh must leave ONE fraction: the second pass reads what the footer just
   published. */
let footerCount = '27 of 35 packed';
const orderMeta = { edit: footerCount };
const orderController = context.createGearPackEditModalController({
  header() { return {}; },
  modeState() { return { edit: true, deadweight: true, summary: true, def: 'edit' }; },
  journeyMeta() { return orderMeta; },
  renderMode() {},
  // The footer's paint, in one line: this is the list-scoped answer.
  onContentChange() { orderMeta.edit = '0 of 31 packed'; },
});
assert(orderController.open({ slot: { id: 'order-card' } }) === true,
  'opens a session whose strip starts on the count the host had before the footer');
const orderSpan = makeNode('span', false);
orderSpan.setAttribute('data-gp-em-meta', 'edit');
orderSpan.textContent = footerCount;
orderController.element().tabs = [orderSpan];
orderController.refresh();
assert(orderSpan.textContent === '0 of 31 packed',
  'the refresh ends on the fraction the footer published, not the one painted before it (got '
    + orderSpan.textContent + ')');
orderController.close();
// The contract is only live if the host supplies it: the strip must carry the
// `data-gp-em-meta` seam AND the adapter must provide the fresh copy.
const packWidgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
assert(/class="gp-em-jstep-meta" data-gp-em-meta="/.test(packWidgetSrc),
  'each stage caption carries the data-gp-em-meta key the controller rewrites');
assert(/journeyMeta: function \(\) \{ return _gpJourneyMeta\(\); \}/.test(packWidgetSrc),
  'and the Gear Pack host answers the controller with a fresh journeyMeta()');
// …and the OTHER half: the caption's input is module state, so a new dialog has
// to drop the previous pack's fraction (otherwise a fresh checklist opens on the
// count of the pack the last dialog was looking at).
assert(/header: function \(\) \{[\s\S]{0,900}_gpEditFooterCounts = null;/.test(packWidgetSrc),
  'a new dialog clears the previous pack\u2019s caption count before it paints the strip');

// Every class this module EMITS must have a RULE in the stylesheet it injects.
//
// `.gp-em-dw-tip` shipped for months as a literal `class="gp-em-dw-tip"` with no
// rule anywhere: it rendered as bare body text wedged between two styled boxes,
// reading like a broken string rather than a tip. Nothing caught it because
// every test asserted on MARKUP — "the tip is there" passed while the tip was
// invisible as a component.
//
// The instrument has to be the pair (class in markup, selector in CSS), because
// that is the defect: one without the other. Scope is the literal `class="…"`
// attributes, which is where a hand-written class lands; classes composed by
// string concatenation are covered by the assertions that read their rendered
// output.
const modalSrc = fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8');
const emittedClasses = new Set();
(modalSrc.match(/class="([a-z0-9 \-]+)"/g) || []).forEach((attr) => {
  attr.slice(7, -1).split(' ').forEach((cls) => {
    if (/^gp-em-/.test(cls)) emittedClasses.add(cls);
  });
});
// The CSS captured by the injection above. Read from THAT node rather than
// injecting again: the injector memoizes, so a second call returns false and
// appends nothing — which would leave this scan comparing every class against
// an empty string and passing for the wrong reason.
const stylesheetText = styleNode.textContent;
assert(typeof stylesheetText === 'string' && stylesheetText.indexOf('.gp-em-dw-row') !== -1,
  'the captured stylesheet is the real payload, not an empty string');
assert(emittedClasses.size > 20,
  "the scan found the module's own classes (" + emittedClasses.size + "), so it is measuring something");
assert(Array.from(emittedClasses).filter((cls) => stylesheetText.indexOf('.' + cls) === -1).length === 0,
  'no emitted class is missing from the stylesheet: '
    + Array.from(emittedClasses).filter((cls) => stylesheetText.indexOf('.' + cls) === -1).join(', '));

// ONE FRAME, NOT TWO. The stage host (`#gp-em-panel`, the `[data-gp-em-main]`
// element) draws the frame for the stages that paint their own content, but the
// checklist mounts the pack CARD into it and the card already has a border — so
// the dialog showed a rounded box 4px outside the card's own (user report:
// "#gp-em-panel has a rounded border and at-card widget gp-card has border line,
// we only need 1 (the later)"). The card's frame wins wherever a card is mounted.
assert(/#gp-em-panel:has\(> \.gp-card\) \{ border:0; background:transparent; border-radius:0; padding:0; \}/.test(stylesheetText),
  'the stage host drops its own border/background/radius/padding when the pack card supplies one');
assert(/\.gp-em-main\{border-radius:16px;border:1px solid/.test(stylesheetText),
  '…and the frameless stages (dead weight, summary) keep the panel frame, so they are not left borderless');

// A flex row that pairs an ICON with a TEXT NODE must declare a `gap`.
//
// The companion's title shipped as `<span class="gp-em-ico">⚖️</span> Dead Weight
// Breakdown` with no gap and it rendered glued: whitespace-only text between two
// flex items is dropped, not collapsed, so the space in the markup buys nothing.
// `margin-right` on the icon would have fixed this one row and left the next one
// broken, so the assertion is on the RULE SHAPE — every flex `-title` here has
// to carry a gap — and it is a source assertion because the defect IS a missing
// declaration, invisible to any rendered-markup test.
const flexTitles = (stylesheetText.match(/\.[a-z0-9\-]*title\{[^}]*display:flex[^}]*\}/g) || []);
assert(flexTitles.length > 0,
  "the scan found the module's flex title rules (" + flexTitles.length + ")");
const gapless = flexTitles.filter((rule) => !/gap:/.test(rule));
assert(gapless.length === 0,
  'every flex title rule declares a gap (row gap = the space the markup drops): ' + gapless.join(' | '));
assert(/\.gp-em-dwc-title\{[^}]*gap:6px;/.test(stylesheetText),
  'the dead-weight companion\'s own title spaces its icon from its label');

// `rowNames` may be plain strings (an OWNED row, `data-gp-item`) or
// `{ name, missing: true }` (a "not in closet" recommendation row, which
// carries `data-gp-missing` instead). Both are list rows and both are packable
// by clicking their checkbox, so the footer must caption both.
function makeFooterNode(rowNames, exportKind) {
  const controls = {
    '[data-gw-summary]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-pack-all]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-unpack-all]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-confirm]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-load-map]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gp-dw-filter]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gp-dw-mark-all]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-glm-export-pdf]': {
      getAttribute(attr) {
        if (exportKind === 'summary' && attr === 'data-gp-summary-export') return '1';
        if (exportKind === 'deadweight' && attr === 'data-gp-dw-export') return '1';
        return null;
      },
      addEventListener(type, fn) { this.fn = fn; },
    },
    '[data-gp-em-done]': { addEventListener(type, fn) { this.fn = fn; } },
  };
  const rows = (rowNames || []).map((entry) => {
    const missing = entry && typeof entry === 'object';
    const name = missing ? entry.name : entry;
    return {
      getAttribute(attr) {
        if (attr === 'data-gp-item') return missing ? null : name;
        if (attr === 'data-gp-missing') return missing ? name : null;
        return null;
      },
    };
  });
  const main = {
    querySelectorAll(selector) {
      // Both row shapes, as the real list renders them. The mock used to answer
      // only the exact owned-row selector, so widening the real query without
      // widening this made every list-scoped assertion fall back to the whole
      // 67-item closet — the harness disagreeing with the app, which is the
      // failure this suite exists to catch.
      if (selector === '[data-gp-item], [data-gp-missing]') return rows;
      if (selector === '[data-gp-item]') return rows.filter((r) => r.getAttribute('data-gp-item'));
      if (selector === '[data-gp-missing]') return rows.filter((r) => r.getAttribute('data-gp-missing'));
      return [];
    },
  };
  return {
    innerHTML: '',
    parentNode: { querySelector(selector) { return selector === '[data-gp-em-main]' ? main : null; } },
    // FAITHFUL TO THE REAL DOM: a selector whose attribute is absent from the
    // rendered markup finds NOTHING. The plain map used to answer for both
    // sides — a button rendered without its handler, or a handler bound for a
    // button that never rendered — so both failures were invisible here and
    // only visible in the app.
    querySelector(selector) {
      const m = /^\[([a-z0-9-]+)\]$/.exec(selector);
      if (m) {
        const attr = m[1];
        const html = this.innerHTML || '';
        const present = html.indexOf(attr + '=') !== -1
          || html.indexOf(attr + ' ') !== -1
          || html.indexOf(attr + '>') !== -1;
        if (!present) return null;
      }
      return controls[selector] || null;
    },
    controls,
  };
}
const footer = makeFooterNode(['Tent', 'tent', 'Stove']);
let packedNames = null;
let refreshes = 0;
let summaryOpened = 0;
let confirmed = 0;
context.renderGearPackEditFooter(footer, {
  progress() { return { packed: 1, total: 2, pct: 50 }; },
  packedKeys() { return { tent: true }; },
  packedHas(keys, name) { return String(name).toLowerCase() === 'tent'; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: false }; },
  t(key, fallback) { return key === 'widget.gearpack.modal.packAll' ? '<Pack All>' : fallback; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll(names) { packedNames = names; },
  onSummary() { summaryOpened++; },
  onConfirm() { confirmed++; },
  refresh() { refreshes++; },
});
assert(footer.innerHTML.indexOf('gw-progress-card') !== -1
  && footer.innerHTML.indexOf('Pack All') !== -1
  && footer.innerHTML.indexOf('&lt;Pack All&gt;') !== -1
  && footer.innerHTML.indexOf('data-gw-confirm') !== -1,
  'renders the horizontal footer structure and escapes localized labels');
footer.controls['[data-gw-pack-all]'].fn({ stopPropagation() {} });
footer.controls['[data-gw-unpack-all]'].fn({ stopPropagation() {} });
footer.controls['[data-gw-confirm]'].fn({ stopPropagation() {} });
assert(packedNames && packedNames.length === 2 && packedNames[0] === 'Tent' && packedNames[1] === 'Stove',
  'Pack All delegates the deduplicated visible-row universe to the canonical adapter');
assert(confirmed === 1 && refreshes === 3,
  'footer actions delegate mutations and refresh the modal after pack, unpack, and confirm');
// A host that patched the checklist canvas in place owns the footer refresh and
// returns `true`; the footer must not re-mount the whole canvas again.
let uRefreshes = 0;
let uPackCalls = 0;
let uUnpackCalls = 0;
let uUnpackHandled = true;
const uFooter = makeFooterNode(['Tent', 'Stove']);
context.renderGearPackEditFooter(uFooter, {
  progress() { return { packed: 1, total: 2, pct: 50 }; },
  packedKeys() { return { tent: true }; },
  packedHas(keys, name) { return String(name).toLowerCase() === 'tent'; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: false }; },
  t(key, fallback) { return fallback; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() { uPackCalls++; return true; },
  onUnpackAll() { uUnpackCalls++; return uUnpackHandled; },
  refresh() { uRefreshes++; },
});
uFooter.controls['[data-gw-pack-all]'].fn({ stopPropagation() {} });
uFooter.controls['[data-gw-unpack-all]'].fn({ stopPropagation() {} });
assert(uPackCalls === 1 && uUnpackCalls === 1 && uRefreshes === 0,
  'handled pack/unpack presses skip the footer canvas refresh');
uUnpackHandled = false;
uFooter.controls['[data-gw-unpack-all]'].fn({ stopPropagation() {} });
assert(uUnpackCalls === 2 && uRefreshes === 1,
  'an unhandled unpack press keeps the full canvas refresh');
// ── The footer no longer renders the two read-only reports ─────────────────
// Summary and Pack Load Map MOVED to the header action cluster (user request:
// 2 buttons · separator · 2 buttons where the header note used to be). The
// footer must therefore NOT render them — a second copy here would drift from
// the header's gated one. The report wiring is asserted in GearPackWidget's
// header-cluster tests; this guards the footer half of that contract.
assert(footer.innerHTML.indexOf('data-gw-summary') === -1
  && footer.innerHTML.indexOf('data-gw-load-map') === -1,
  'the checklist footer no longer renders Summary / Pack Load Map (they live in the header now)');

// ── The report LABELS still name their views — asserted where they live ─────
// The buttons moved to the header cluster (built by `_gpEditHeadActionsHtml` in
// GearPackWidget). The Load-Map label must match the view title it opens, the
// same ONE-name contract the footer used to carry. Here we assert the dictionary
// still holds that title so the header test that reads it is measuring a real
// value; the button markup itself is asserted against these keys in the widget.
const i18nDictText = fs.readFileSync(path.join(__dirname, '../../../js/i18n-dict.mjs'), 'utf8');
function dictValue(key) {
  const match = i18nDictText.match(new RegExp("'" + key + "': '([^']*)'"));
  return match ? match[1] : null;
}
assert(!!dictValue('widget.gearPack.loadmap.title'),
  'the Pack Load Map title dictionary value still exists for the header button to name itself after');

const emptyFooter = makeFooterNode([]);
let emptyConfirmed = 0;
context.renderGearPackEditFooter(emptyFooter, {
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  confirmState() { return {}; },
  onConfirm() { emptyConfirmed++; },
});
emptyFooter.controls['[data-gw-confirm]'].fn({ stopPropagation() {} });
assert(emptyConfirmed === 1,
  'Confirm with an empty checklist confirms anyway — the pack is optional, no item is required');

// The footer counts the LIST, not the closet. Reproduces the reported state
// exactly: a user who owns 67 items has a checklist on screen whose rows are
// all packed, and the footer used to read "19 of 67 Packed (28%)" with a 28%
// bar and "Pack All 0" directly beneath it — the list said 100% and the
// number said 28%, in the same three lines.
// ── "Not in closet" rows are list rows too (user request) ───────────────────
// The Edit-Pack modal lists two row shapes: an OWNED row (`data-gp-item`) and a
// "not in closet" recommendation (`data-gp-missing`). Both are packable by
// clicking their checkbox, so the footer has to caption both — it used to read
// only the owned shape, which left its fraction, its Pack All badge and its
// Pack All target describing a list the user could plainly see rows missing from.
const ghostFooter = makeFooterNode([
  'Tent', 'Stove',
  { name: 'Adidas t shirt blue', missing: true },
]);
let ghostPackedNames = null;
context.renderGearPackEditFooter(ghostFooter, {
  progress() { return { packed: 1, total: 3, pct: 33 }; },
  packedKeys() { return { tent: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: false }; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll(names) { ghostPackedNames = names; },
  onConfirm() {},
  refresh() {},
});
const ghostHtml = ghostFooter.innerHTML;
assert(/1 of 3 Packed \(33%\)/.test(ghostHtml),
  'the status line counts the "not in closet" rows as rows (got: '
    + (ghostHtml.match(/[^<>]*Packed \([^)]*\)/) || [''])[0] + ')');
ghostFooter.controls['[data-gw-pack-all]'].fn({ stopPropagation() {} });
assert(ghostPackedNames && ghostPackedNames.length === 3
  && ghostPackedNames.indexOf('Adidas t shirt blue') !== -1,
  'Pack All packs the "not in closet" rows too — they are packable like any other row (got: '
    + JSON.stringify(ghostPackedNames) + ')');

// A "not in closet" row that HAS a closet match packs the OWNED name, so the
// footer must count that same name or the caption and the pack disagree.
const matchedFooter = makeFooterNode([
  'Merino Base Layer',
  { name: 'Adidas t shirt blue', missing: true },
]);
let matchedNames = null;
context.renderGearPackEditFooter(matchedFooter, {
  progress() { return { packed: 0, total: 2, pct: 0 }; },
  packedKeys() { return {}; },
  packedHas() { return false; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: false }; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  // The caller's single rule, as GearPackWidget supplies it.
  resolvePackName(name) { return name === 'Adidas t shirt blue' ? 'Adidas t shirt' : name; },
  onPackAll(names) { matchedNames = names; },
  onConfirm() {},
  refresh() {},
});
matchedFooter.controls['[data-gw-pack-all]'].fn({ stopPropagation() {} });
assert(matchedNames && matchedNames.indexOf('Adidas t shirt') !== -1
  && matchedNames.indexOf('Adidas t shirt blue') === -1,
  'a "not in closet" row with a closet match is counted under the OWNED name, so the footer and '
  + 'the row checkbox agree about what is packed (got: ' + JSON.stringify(matchedNames) + ')');

const listFooter = makeFooterNode(['Tent', 'Stove', 'Quilt']);
listFooter.querySelector = makeFooterNode([]).querySelector;
let listPackedNames = null;
context.renderGearPackEditFooter(listFooter, {
  progress() { return { packed: 19, total: 67, pct: 28 }; },
  packedKeys() { return { tent: true, stove: true, quilt: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: false }; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll(names) { listPackedNames = names; },
  onConfirm() {},
  refresh() {},
});
const listHtml = listFooter.innerHTML;
assert(/3 of 3 Packed \(100%\)/.test(listHtml),
  'the status line counts the checklist rows on screen, not the 67-item closet (got: '
    + (listHtml.match(/[^<>]*Packed \([^)]*\)/) || [''])[0] + ')');
assert(/Confirm gear packed \(3\/3\)/.test(listHtml),
  'the confirm CTA states the same list fraction as the status line above it');
assert(/width:100%/.test(listHtml),
  'the progress bar fills to the list fraction, not the universe 28%');
assert(listHtml.indexOf('19 of 67') === -1 && listHtml.indexOf('width:28%') === -1,
  'the closet-wide universe never reaches the footer while rows are rendered');
// THE STRIP ASKS THE SAME QUESTION (user report 2026-11-21: the journey strip
// read "29 of 31 packed" while the footer under the list read "29 of 29 Packed
// (100%)"). The host feeds the Edit caption from this helper, so the two
// numbers cannot be counts of different collections.
const stripScope = context.packListCounts(listFooter, {
  progress() { return { packed: 19, total: 67 }; },
  packedKeys() { return { tent: true, stove: true, quilt: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
});
assert(stripScope.packed === 3 && stripScope.total === 3,
  'the journey strip reports the same list-scoped fraction as the footer (got '
    + stripScope.packed + ' of ' + stripScope.total + ')');

// THE PLAN'S LINES ARE ONE ROW IN THE FOOTER TOO (user report 2026-12-11: "I
// packed this, it should count as 1 row but here it counts more" — the footer
// read "6 of 41 Packed" and "Unpack All 6" over a band whose own head states
// "1 row from the plan"). The list DRAWS every line, so counting drawn names
// counted the whole section as gear; it collapses to one row, packed from the
// section's own key, exactly as the progress bridge counts it.
const planFooter = makeFooterNode([
  'Tent',
  'Baked oat flapjack', 'Instant mash & cheese', 'Salted rice balls', 'Noodle soup, miso style',
  'Water Carry 3.0L', 'Electrolyte Tabs x6',
]);
let planPackedNames = null;
context.renderGearPackEditFooter(planFooter, {
  // The bridge's own numbers: the gear alone (Tent = 1), because the plan is a
  // mirror and no longer a row of the pack.
  progress() { return { packed: 1, total: 1, pct: 100 }; },
  packedKeys() { return { tent: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
  // The caller's authorship answer, as GearPackWidget supplies it.
  isPlanRow(name) {
    return ['Baked oat flapjack', 'Instant mash & cheese', 'Salted rice balls',
      'Noodle soup, miso style', 'Water Carry 3.0L', 'Electrolyte Tabs x6'].indexOf(name) !== -1;
  },
  planSectionPacked() { return true; },
  // Not confirmed yet: the CTA's count is only stated in the open state.
  confirmState() { return { packedComplete: false }; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll(names) { planPackedNames = names; },
  onConfirm() {},
  refresh() {},
});
const planHtml = planFooter.innerHTML;
assert(/1 of 1 Packed \(100%\)/.test(planHtml),
  'seven plan lines add no row beside the one gear row (got: '
    + (planHtml.match(/[^<>]*Packed \([^)]*\)/) || [''])[0] + ')');
assert(/Confirm gear packed \(1\/1\)/.test(planHtml),
  'and the confirm CTA states the same gear-only fraction');
assert(/Unpack All <span class="gw-pp-badge"[^>]*>1</.test(planHtml),
  'with Unpack All badged 1, not one badge per mirrored line (got: '
    + (planHtml.match(/Unpack All[\s\S]{0,80}/) || [''])[0] + ')');
assert(planHtml.indexOf('6 of 41') === -1 && planHtml.indexOf('of 7 Packed') === -1,
  'the registry of mirrored lines never reaches the caption');
planFooter.controls['[data-gw-pack-all]'].fn({ stopPropagation() {} });
assert(planPackedNames && planPackedNames.length === 1 && planPackedNames[0] === 'Tent',
  'while Pack All packs only the gear — never a mirrored plan line (got '
    + JSON.stringify(planPackedNames) + ')');
// THE HOST AS IT ACTUALLY IS (user report 2026-12-11: "still counting 5 instead
// of 1 when I pack this row"). Every assertion above HANDS `packListCounts` an
// `isPlanRow`; the real host did not, and the bridge behind it only knows the
// plan rows a surface recorded — so the plan's derived meals and essentials
// were counted one by one and the footer read "5 of 40 Packed" over a band
// whose own head states "1 row from the plan". The section the list DRAWS is
// the row, so the count has to collapse from the DOM alone.
const domSectionRows = [
  'Baked oat flapjack', 'Cold-soak couscous & tuna', 'Salted rice balls',
  'Noodle soup, miso style', 'Water Carry 3.0L', 'Electrolyte Tabs x6', 'Pet Food 0.09kg',
].map((name) => ({
  getAttribute(attr) { return attr === 'data-gp-item' ? name : null; },
}));
const domGearRows = ['Tent', 'Stove'].map((name) => ({
  getAttribute(attr) { return attr === 'data-gp-item' ? name : null; },
}));
const domPlanSection = {
  querySelector(sel) {
    return sel === '[data-gp-plan-sec-cb]'
      ? { getAttribute: (attr) => (attr === 'aria-checked' ? 'true' : null) }
      : null;
  },
  querySelectorAll(sel) {
    return /data-gp-item/.test(sel) ? domSectionRows : [];
  },
};
const domMain = {
  querySelector(sel) { return sel === '[data-gp-sub-plan]' ? domPlanSection : null; },
  querySelectorAll(sel) {
    return /data-gp-item/.test(sel) ? domGearRows.concat(domSectionRows) : [];
  },
};
const domFooter = {
  innerHTML: '',
  parentNode: { querySelector(sel) { return sel === '[data-gp-em-main]' ? domMain : null; } },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};
context.renderGearPackEditFooter(domFooter, {
  progress() { return { packed: 3, total: 9, pct: 33 }; },
  packedKeys() { return { tent: true, stove: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
  // NO `isPlanRow` here — that is the point.
  confirmState() { return { packedComplete: false }; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onConfirm() {},
  refresh() {},
});
assert(/2 of 2 Packed \(100%\)/.test(domFooter.innerHTML),
  'the drawn plan section counts as NO row even when no plan-row answer is supplied (got: '
    + (domFooter.innerHTML.match(/[^<>]*Packed \([^)]*\)/) || [''])[0] + ')');
assert(domFooter.innerHTML.indexOf('of 9 Packed') === -1,
  'and its seven lines never reach the caption');

// Nothing packed yet in the list: still the LIST that is reported, and the
// warning state keys off it.
const emptyListFooter = makeFooterNode(['Tent', 'Stove']);
emptyListFooter.querySelector = makeFooterNode([]).querySelector;
context.renderGearPackEditFooter(emptyListFooter, {
  progress() { return { packed: 19, total: 67, pct: 28 }; },
  packedKeys() { return {}; },
  packedHas() { return false; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return {}; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() {},
  onConfirm() {},
  refresh() {},
});
assert(/0 of 2 Packed \(0%\)/.test(emptyListFooter.innerHTML),
  'an unpacked list reports 0 of ITS rows, not the closet total');
assert(/Confirm gear packed \(0\/2\)/.test(emptyListFooter.innerHTML),
  'the confirm CTA follows the list into its empty state');
assert(/gw-pp-fill warn/.test(emptyListFooter.innerHTML),
  'the warning fill keys off the list, so an all-unpacked list still warns');
// The other shape of the same lie: rows on screen, and NO universe at all to
// count them against — the derived hydration rows on a first run (empty closet,
// no plan yet). "No items in your checklist yet" sat above three packable rows,
// so the status has to name the LIST it is captioning instead.
const planOnlyFooter = makeFooterNode(['Water Carry 1.0L', 'Food Rations 0.28kg']);
planOnlyFooter.querySelector = makeFooterNode([]).querySelector;
context.renderGearPackEditFooter(planOnlyFooter, {
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  packedKeys() { return {}; },
  packedHas() { return false; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return {}; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() {},
  onConfirm() {},
  refresh() {},
});
const planOnlyHtml = planOnlyFooter.innerHTML;
assert(/Nothing packed yet — 2 items listed/.test(planOnlyHtml),
  'rows on screen with an empty universe: the status names the rows instead of claiming an '
    + 'empty checklist (got: ' + (planOnlyHtml.match(/gw-pp-status[^>]*>(.*?)<\/span>/) || ['', ''])[1] + ')');
assert(planOnlyHtml.indexOf('No items in your checklist yet') === -1 &&
  /<button[^>]*data-gw-pack-all(?![^>]*\sdisabled)/.test(planOnlyHtml),
  'the same case keeps the bulk actions live — there IS a list to pack');
// With nothing rendered there is no list to describe, so the footer falls back
// to the universe rather than claiming "0 of 0".
const unrenderedFooter = makeFooterNode([]);
unrenderedFooter.querySelector = makeFooterNode([]).querySelector;
context.renderGearPackEditFooter(unrenderedFooter, {
  progress() { return { packed: 19, total: 67, pct: 28 }; },
  packedKeys() { return {}; },
  packedHas() { return false; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return {}; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() {},
  onConfirm() {},
  refresh() {},
});
assert(/19 of 67 Packed/.test(unrenderedFooter.innerHTML),
  'with no rows rendered the footer still falls back to the checklist universe');

// The DEAD WEIGHT tab shows a review list, not the checklist, so the footer
// that captions the checklist (bar + Pack All / Unpack All / Summary) was
// captioning a list that was not on screen — and its three bulk actions
// packed rows the user was not looking at (user report: with Dead weight
// selected, the footer "should be hidden"). It keeps ONE control: the green
// confirm CTA, relabelled, because its counts were the same contradiction.
const dwFooter = makeFooterNode(['Tent', 'Stove', 'Quilt']);
let dwConfirmed = 0;
let dwPacked = 0;
let dwSummaryOpened = 0;
let dwMapOpened = 0;
context.renderGearPackEditFooter(dwFooter, {
  mode: 'deadweight',
  progress() { return { packed: 20, total: 68, pct: 29 }; },
  packedKeys() { return { tent: true, stove: true, quilt: true }; },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return { packedComplete: true }; },
  t(key, fallback) { return fallback; },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() { dwPacked++; },
  onUnpackAll() { dwPacked++; },
  onSummary() { dwSummaryOpened++; },
  onLoadMap() { dwMapOpened++; },
  onConfirm() { dwConfirmed++; },
  refresh() {},
});
const dwHtml = dwFooter.innerHTML;
assert(dwHtml.indexOf('gw-pp-track') === -1 && dwHtml.indexOf('gw-pp-col') === -1
  && dwHtml.indexOf('data-gw-pack-all') === -1 && dwHtml.indexOf('data-gw-unpack-all') === -1,
  'the deadweight tab hides the progress card and the checklist\'s bulk writers');
// The two read-only reports (Summary / Pack Load Map) are available in EVERY
// tab because they now live in the header action cluster, not a per-tab footer
// copy. The deadweight footer must therefore NOT render them — a second copy
// here would drift from the header's gated one. (The header renders them once,
// above both tabs; asserted in GearPackWidget's header-cluster tests.)
assert(dwHtml.indexOf('data-gw-summary') === -1 && dwHtml.indexOf('data-gw-load-map') === -1,
  'the deadweight tab does not re-render the reports — they live in the header for every tab');
assert(dwHtml.indexOf('Packed (') === -1 && dwHtml.indexOf('20 of 68') === -1
  && dwHtml.indexOf('Confirm gear packed') === -1,
  'the deadweight tab states no pack fraction — the numbers it hid are the ones it no longer claims');
assert(/data-gw-confirm/.test(dwHtml) && /gw-confirm-btn dialed/.test(dwHtml) && />OK</.test(dwHtml),
  'the deadweight tab keeps the green confirm CTA, relabelled to a plain OK');
dwFooter.querySelector('[data-gw-confirm]').fn({ stopPropagation() {} });
assert(dwConfirmed === 1 && dwPacked === 0,
  'the OK is the same confirm control and never packs anything on the way');
// The footer's `onSummary` / `onLoadMap` handlers are never called from here
// anymore: the footer renders no report button to bind them, so both counters
// stay at zero. This is the footer half of "reports live in the header" — a
// report that fired from THIS footer would be a stale second owner.
assert(dwSummaryOpened === 0 && dwMapOpened === 0 && dwPacked === 0 && dwConfirmed === 1,
  'the deadweight footer writes nothing and opens no report — reports are the header\'s job now');
// The OK is an ACKNOWLEDGEMENT in this tab, not the confirm gesture. Pressing it
// used to run `globalFinishPacking`, which re-wrote "packed complete" and
// toasted "All recommended gear is packed — you're ready to start!" while the
// user was reviewing what they never used (user report). A host that offers
// `onAcknowledge` gets that instead; a host that does not keeps the old wiring,
// so the control still leaves the dialog.
const dwAckFooter = makeFooterNode([]);
let dwAcks = 0;
let dwAckConfirms = 0;
context.renderGearPackEditFooter(dwAckFooter, {
  mode: 'deadweight',
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  confirmState() { return { packedComplete: true }; },
  onAcknowledge() { dwAcks++; },
  onConfirm() { dwAckConfirms++; },
});
dwAckFooter.querySelector('[data-gw-confirm]').fn({ stopPropagation() {} });
assert(dwAcks === 1 && dwAckConfirms === 0,
  'the deadweight OK acknowledges the review and never re-confirms the pack');
// An empty pack still takes the empty-state branch, exactly as the full
// footer's confirm does — the tab changed the LABEL, not the action.
const dwEmptyFooter = makeFooterNode([]);
let dwEmpty = 0;
context.renderGearPackEditFooter(dwEmptyFooter, {
  mode: 'deadweight',
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  confirmState() { return {} },
  onConfirm() { dwEmpty += 10; },
});
dwEmptyFooter.querySelector('[data-gw-confirm]').fn({ stopPropagation() {} });
assert(dwEmpty === 10,
  'the deadweight OK confirms on an empty pack too — the optional pack has no item requirement');
// Any other mode keeps the full checklist footer.
const editTabFooter = makeFooterNode(['Tent', 'Stove']);
context.renderGearPackEditFooter(editTabFooter, {
  mode: 'edit',
  progress() { return { packed: 1, total: 2, pct: 50 }; },
  packedKeys() { return { tent: true } },
  packedHas(keys, name) { return String(name).toLowerCase() === 'tent'; },
  norm(value) { return String(value).toLowerCase(); },
  confirmState() { return {} },
  tFormat(key, fallback, vars) {
    let value = fallback;
    Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  },
  icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
  onPackAll() {}, onConfirm() {}, refresh() {},
});
assert(/data-gw-pack-all/.test(editTabFooter.innerHTML) && /gw-pp-track/.test(editTabFooter.innerHTML),
  'the checklist tab is untouched — only the deadweight tab changes');

// ── The review steps' footer: progress + the ONE thing they can do ──
// User request: the pack footer belongs to EVERY step of the stepper, and it
// has to be context aware — "for how to pack a Done button should be enough".
// The map and the summary draw no checklist rows, so the footer cannot count
// them; it reads the pack owner's progress seam and offers the way back.
for (const mode of ['packmap', 'summary']) {
  const reviewFooter = makeFooterNode(['Tent', 'Stove']);
  let back = 0;
  context.renderGearPackEditFooter(reviewFooter, {
    mode,
    progress() { return { packed: 1, total: 2, pct: 50 }; },
    t(key, fallback) { return fallback; },
    tFormat(key, fallback, vars) {
      let value = fallback;
      Object.keys(vars || {}).forEach((name) => { value = value.split('{' + name + '}').join(String(vars[name])); });
      return value;
    },
    icon(name, className) { return '<i class="' + className + '">' + name + '</i>'; },
    onDone() { back++; },
  });
  assert(reviewFooter.innerHTML.indexOf('data-gp-em-done') !== -1
    && reviewFooter.innerHTML.indexOf('1 of 2 Packed (50%)') !== -1,
    mode + ': the review footer states the pack progress and offers Done');
  assert(reviewFooter.innerHTML.indexOf('data-gw-pack-all') === -1
    && reviewFooter.innerHTML.indexOf('data-gw-unpack-all') === -1
    && reviewFooter.innerHTML.indexOf('data-gw-confirm') === -1,
    mode + ': and it ships none of the checklist writes');
  /* BOTH review steps carry the Load Map export (user request: the same control
     in How to Pack and in Summary), so neither review is a dead end for the
     one document it can produce. */
  assert(reviewFooter.innerHTML.indexOf('data-glm-export-pdf') !== -1
    && reviewFooter.innerHTML.indexOf('Export PDF') !== -1,
    mode + ': and it offers the Load Map export');
  const doneBtn = reviewFooter.controls['[data-gp-em-done]'];
  assert(doneBtn && typeof doneBtn.fn === 'function', mode + ': the Done button is wired');
  if (doneBtn) doneBtn.fn({ stopPropagation() {} });
  assert(back === 1, mode + ': Done leaves through the host seam (the host closes the dialog)');
  // The button promises a CLOSE now (user report: "done here should close the
  // panel"), not a jump back to the list the review already summarises.
  assert(reviewFooter.innerHTML.indexOf('title="Close the checklist"') !== -1,
    mode + ': and it promises a close, not a jump back to the list');
}

// The DEAD WEIGHT step has its OWN export: the tab lists what earned nothing, so
// its PDF is that list, not the Pack Load Map the other tabs print.
{
  let dwExports = 0;
  const dwExportFooter = makeFooterNode(['Tent'], 'deadweight');
  context.renderGearPackEditFooter(dwExportFooter, {
    mode: 'deadweight',
    progress() { return { packed: 1, total: 2, pct: 50 }; },
    packedKeys() { return { tent: true }; },
    packedHas(keys, name) { return String(name).toLowerCase() === 'tent'; },
    norm(value) { return String(value).toLowerCase(); },
    confirmState() { return {}; },
    hasDeadWeight() { return true; },
    onExportDeadWeight() { dwExports++; },
    onAcknowledge() {},
  });
  assert(dwExportFooter.innerHTML.indexOf('data-glm-export-pdf') !== -1
    && dwExportFooter.innerHTML.indexOf('data-gp-dw-export="1"') !== -1
    && dwExportFooter.innerHTML.indexOf('Export PDF') !== -1,
    'dead weight: the footer offers its own Dead Weight export');
  assert(/aria-label="Export the dead weight list as a PDF"/.test(dwExportFooter.innerHTML),
    'dead weight: and names the document it exports');
  assert(dwExportFooter.innerHTML.indexOf('data-gp-dw-filter') !== -1
    && dwExportFooter.innerHTML.indexOf('data-gp-dw-mark-all') !== -1,
    'dead weight: and it still ships its own two review controls');
  dwExportFooter.controls['[data-glm-export-pdf]'].fn({ stopPropagation() {} });
  assert(dwExports === 1,
    'dead weight: the export is wired to its own list, not to the Load Map');

  const dwExportNone = makeFooterNode(['Tent'], 'deadweight');
  context.renderGearPackEditFooter(dwExportNone, {
    mode: 'deadweight',
    progress() { return { packed: 1, total: 2, pct: 50 }; },
    packedKeys() { return { tent: true }; },
    packedHas(keys, name) { return String(name).toLowerCase() === 'tent'; },
    norm(value) { return String(value).toLowerCase(); },
    confirmState() { return {}; },
    hasDeadWeight() { return false; },
    onAcknowledge() {},
  });
  assert(/data-glm-export-pdf="1"[^>]*disabled/.test(dwExportNone.innerHTML),
    'dead weight: the export is disabled when no packed row is marked unused');
}

// The SUMMARY step exports the trip summary it reports — not the Load Map the
// How to Pack step prints.
{
  let summaryExports = 0;
  const sumFooter = makeFooterNode(['Tent'], 'summary');
  context.renderGearPackEditFooter(sumFooter, {
    mode: 'summary',
    progress() { return { packed: 19, total: 19, pct: 100 }; },
    confirmState() { return {}; },
    hasTripSummary() { return true; },
    onExportTripSummary() { summaryExports++; },
    onDone() {},
  });
  assert(sumFooter.innerHTML.indexOf('data-glm-export-pdf') !== -1
    && sumFooter.innerHTML.indexOf('data-gp-summary-export="1"') !== -1
    && sumFooter.innerHTML.indexOf('Export PDF') !== -1,
    'summary: the footer offers its own trip-summary export');
  assert(/aria-label="Export the trip summary as a PDF"/.test(sumFooter.innerHTML),
    'summary: and names the document it exports');
  sumFooter.controls['[data-glm-export-pdf]'].fn({ stopPropagation() {} });
  assert(summaryExports === 1,
    'summary: the export is wired to the trip summary, not to the Load Map');

  const sumNone = makeFooterNode(['Tent'], 'summary');
  context.renderGearPackEditFooter(sumNone, {
    mode: 'summary',
    progress() { return { packed: 19, total: 19, pct: 100 }; },
    confirmState() { return {}; },
    hasTripSummary() { return false; },
    onDone() {},
  });
  assert(/data-glm-export-pdf="1"[^>]*disabled/.test(sumNone.innerHTML),
    'summary: the export is disabled when the summary has no packed rows');
}


let toggled = '';
const deadweightButton = {
  attrs: { 'data-gp-dw-name': 'Puffy <Jacket>' },
  getAttribute(name) { return this.attrs[name] || null; },
  addEventListener(type, fn) { this._type = type; this._fn = fn; },
};
let deadweightMain = {
  innerHTML: '',
  querySelectorAll(selector) {
    return selector === '[data-gp-dw-toggle]' ? [deadweightButton] : [];
  },
};
context.renderGearPackDeadWeight(deadweightMain, {
  viewModel() {
    return {
      items: [{ name: 'Puffy <Jacket>', category: 'Clothing', weight: 450 }],
      packedKeys: { 'puffy <jacket>': true },
      usedKeys: { 'puffy <jacket>': false },
      live: true,
    };
  },
  esc(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  fmtWt(value) { return value + ' g'; },
  catIcon() { return 'C'; }, catOfItem(item) { return item.category; },
  norm(value) { return String(value).toLowerCase(); },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  onToggle(name) { toggled = name; },
});
if (typeof deadweightButton._fn === 'function') deadweightButton._fn({ stopPropagation() {} });
assert(deadweightMain.innerHTML.indexOf('Puffy &lt;Jacket&gt;') !== -1,
  'renders the Dead Weight rows escaped in the modal module');

// ── Notes on an unused item (user request: "adding notes to a non used
// element (it should update the item's note)") ───────────────────────────
// The editor is only OFFERED where a save can land: an unused, editable row
// with a closet record behind it. It is prefilled with the item's own note
// (saving replaces it), and a refused save keeps the editor open so the user's
// words are never thrown away by a failure they cannot see.
let noteSaved = null;
let noteRerenders = 0;
const noteInput = {
  value: 'Strap frayed, needs a repair', defaultValue: 'Bought 2024',
  focus() { this._focused = true; }, setSelectionRange() {},
  addEventListener(type, fn) { this._type = type; this._fn = fn; },
};
const notePanel = {
  id: 'gp-em-dw-note-1', hidden: true, _aria: '',
  setAttribute(name, value) { if (name === 'aria-hidden') this._aria = String(value); },
  querySelector(sel) {
    if (sel === '[data-gp-dw-note-input]') return noteInput;
    if (sel === '[data-gp-dw-note-cancel]') return noteCancelBtn;
    return null;
  },
};
const noteOpenBtn = {
  attrs: { 'data-gp-dw-note': 'Puffy Jacket', 'aria-controls': 'gp-em-dw-note-1', 'aria-expanded': 'false' },
  getAttribute(name) { return this.attrs[name] || null; },
  setAttribute(name, value) { this.attrs[name] = String(value); },
  addEventListener(type, fn) { this._type = type; this._fn = fn; },
  focus() { this._focused = true; },
};
const noteSaveBtn = {
  attrs: { 'data-gp-dw-note-save': 'Puffy Jacket' },
  getAttribute(name) { return this.attrs[name] || null; },
  closest() { return notePanel; },
  addEventListener(type, fn) { this._type = type; this._fn = fn; },
};
const noteCancelBtn = {
  closest() { return notePanel; },
  addEventListener(type, fn) { this._type = type; this._fn = fn; },
  click() { if (typeof this._fn === 'function') this._fn({ stopPropagation() {} }); },
};
const noteMain = {
  innerHTML: '',
  querySelectorAll(sel) {
    if (sel === '[data-gp-dw-note]') return [noteOpenBtn];
    if (sel === '[data-gp-dw-note-panel]') return [notePanel];
    if (sel === '[data-gp-dw-note-save]') return [noteSaveBtn];
    if (sel === '[data-gp-dw-note-cancel]') return [noteCancelBtn];
    if (sel === '[data-gp-dw-note-input]') return [noteInput];
    return [];
  },
  querySelector(sel) { return sel === '#gp-em-dw-note-1' ? notePanel : null; },
};
function noteCtx(overrides) {
  return Object.assign({
    viewModel() {
      return {
        items: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
        packedKeys: { 'puffy jacket': true },
        usedKeys: { 'puffy jacket': false },
        live: true,
      };
    },
    esc(v) { return String(v); }, fmtWt(v) { return v + ' g'; },
    catIcon() { return 'C'; }, catOfItem(i) { return i.category; },
    norm(v) { return String(v).toLowerCase(); },
    packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
    icon() { return ''; },
    rowNote() { return 'Bought 2024'; },
    onSaveNote(name, note) { noteSaved = { name, note }; return true; },
    onRerender() { noteRerenders += 1; },
    t(key, fallback) { return fallback; },
    tFormat(key, fallback, vars) {
      let value = fallback;
      Object.keys(vars || {}).forEach((n) => { value = value.split('{' + n + '}').join(String(vars[n])); });
      return value;
    },
  }, overrides || {});
}
context.renderGearPackDeadWeight(noteMain, noteCtx());
assert(noteMain.innerHTML.indexOf('data-gp-dw-note="Puffy Jacket"') !== -1
  && noteMain.innerHTML.indexOf('data-gp-dw-note-input="1"') !== -1,
  'an unused row offers the note door and its editor');
assert(noteMain.innerHTML.indexOf('Bought 2024</textarea>') !== -1,
  'and the editor is prefilled with the item\u2019s own note, because saving replaces it');
assert(noteMain.innerHTML.indexOf('data-gp-dw-note-panel') !== -1
  && /data-gp-dw-note-panel="Puffy Jacket"[^>]*hidden/.test(noteMain.innerHTML),
  'the editor ships closed, as a sibling of the row rather than inside its button');
// The door opens its panel and moves focus into the field.
noteOpenBtn._fn({ stopPropagation() {} });
assert(notePanel.hidden === false && noteOpenBtn.attrs['aria-expanded'] === 'true'
  && notePanel._aria === 'false' && noteInput._focused === true,
  'pressing Note reveals the editor, announces it and focuses the field');
// Saving hands the text to the HOST, which owns the closet write.
noteSaveBtn._fn({ stopPropagation() {} });
assert(noteSaved && noteSaved.name === 'Puffy Jacket' && noteSaved.note === 'Strap frayed, needs a repair',
  'Save passes the name and the text to the host seam');
assert(noteRerenders === 1,
  'and repaints through the host, so the row and the closet agree');
// A refusal leaves the editor open with the user's words in it.
const refusedMain = { innerHTML: '', querySelectorAll: noteMain.querySelectorAll, querySelector: noteMain.querySelector };
noteRerenders = 0;
noteSaved = null;
notePanel.hidden = false;
context.renderGearPackDeadWeight(refusedMain, noteCtx({ onSaveNote() { return false; } }));
noteSaveBtn._fn({ stopPropagation() {} });
assert(noteSaved === null && noteRerenders === 0 && notePanel.hidden === false,
  'a refused save keeps the editor open instead of discarding the text');
// A USED row has no note door: the note explains a verdict, it is not a second
// way to edit the bag.
const usedMain = { innerHTML: '', querySelectorAll() { return []; } };
context.renderGearPackDeadWeight(usedMain, noteCtx({
  viewModel() {
    return {
      items: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
      packedKeys: { 'puffy jacket': true },
      usedKeys: { 'puffy jacket': true },
      live: true,
    };
  },
}));
assert(usedMain.innerHTML.indexOf('data-gp-dw-note') === -1,
  'a used row offers no note door');
// …and neither has a row with NO closet record (rowNote → null): saving would
// have nowhere to land.
const orphanMain = { innerHTML: '', querySelectorAll() { return []; } };
context.renderGearPackDeadWeight(orphanMain, noteCtx({ rowNote() { return null; } }));
assert(orphanMain.innerHTML.indexOf('data-gp-dw-note') === -1,
  'a row with no closet item behind it offers no note door');
// The totals are the CARD's now (one statement of the figures, not three), so
// the list asserts their ABSENCE — and the card asserts them.
assert(deadweightMain.innerHTML.indexOf('gp-em-dw-sum') === -1
  && deadweightMain.innerHTML.indexOf('Dead weight:') === -1,
  'the list prints no totals of its own: they live in the companion card');
const totalsCard = { innerHTML: '' };
context.renderGearPackDeadWeightCompanion(totalsCard, {
  viewModel() {
    return {
      items: [{ name: 'Puffy <Jacket>', category: 'Clothing', weight: 450 }],
      packedKeys: { 'puffy <jacket>': true },
      usedKeys: { 'puffy <jacket>': false },
      live: true,
    };
  },
  esc(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  fmtWt(value) { return value + ' g'; },
  catIcon() { return 'C'; }, catOfItem(item) { return item.category; },
  norm(value) { return String(value).toLowerCase(); },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  onTagCloset() { return { tagged: 0, notInCloset: 0 }; },
});
assert(totalsCard.innerHTML.indexOf('Dead weight: 450 g') !== -1
  && totalsCard.innerHTML.indexOf('1 item unused') !== -1,
  '…and the card states them, once, from the same summary the bars divide');
// The "None / n marked, no recorded weight" RULE travelled with the numbers,
// so it can no longer differ between two surfaces painting the same figures.
const zeroWeightCard = { innerHTML: '' };
context.renderGearPackDeadWeightCompanion(zeroWeightCard, {
  viewModel() {
    return {
      items: [{ name: 'Bivy', category: 'Shelter', weight: 0 }],
      packedKeys: { bivy: true },
      usedKeys: { bivy: false },
      live: true,
    };
  },
  esc(value) { return String(value); },
  fmtWt(value) { return value + ' g'; },
  catIcon() { return 'S'; }, catOfItem(item) { return item.category; },
  norm(value) { return String(value).toLowerCase(); },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  onTagCloset() { return { tagged: 0, notInCloset: 0 }; },
});
assert(zeroWeightCard.innerHTML.indexOf('1 marked, no recorded weight') !== -1
  && zeroWeightCard.innerHTML.indexOf('Dead weight: None') === -1,
  'a flagged item the seam weighs at 0 g reads "1 marked, no recorded weight", never "None" beside a count of 1');
assert(toggled === 'Puffy <Jacket>' && deadweightButton._type === 'click',
  'Dead Weight toggles delegate the canonical mutation through the adapter');

// ── GROUPED BY CATEGORY, and a row opens the item's details ────────────────
// A flat list of 17 rows buried the answer ("which did I not need?") and the
// category was on every row as an icon ALONE, so three identical-looking rows
// were indistinguishable without reading each name. The header now states the
// category, the count and that group's own dead-weight grams.
const groupMain = { innerHTML: '', querySelectorAll: () => [] };
context.renderGearPackDeadWeight(groupMain, {
  viewModel() {
    return {
      items: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Sun Hat', category: 'Clothing', weight: 45 },
        { name: 'Tent', category: 'Shelter', weight: 1800 },
      ],
      packedKeys: { 'puffy jacket': true, 'sun hat': true, tent: true },
      usedKeys: { 'puffy jacket': false },
      live: true,
    };
  },
  esc(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
  fmtWt(value) { return value + ' g'; },
  catIcon(cat) { return '[' + cat + ']'; },
  catOfItem(item) { return item.category; },
  catLabel(cat) { return String(cat || 'Other'); },
  // Shelter is deliberately ranked FIRST so the assertion proves the caller's
  // order is honoured rather than the input order happening to match.
  catRank(cat) { return cat === 'Shelter' ? 0 : cat === 'Clothing' ? 1 : 99; },
  norm(value) { return String(value).toLowerCase(); },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  onToggle() {},
  detailHtml(item) { return '<div class="gp-detail-pop">D:' + item.name + '</div>'; },
});
const groupHtml = groupMain.innerHTML;
assert((groupHtml.match(/gp-em-dw-group-hd/g) || []).length === 2,
  'rows are grouped under one header per category (got '
  + (groupHtml.match(/gp-em-dw-group-hd/g) || []).length + ')');
assert(groupHtml.indexOf('[Shelter]') < groupHtml.indexOf('[Clothing]'),
  'groups follow the OWNER category order, not the input order');
assert(groupHtml.indexOf('2 items · 495 g') !== -1,
  'a group header states its item count and packed weight');
assert(groupHtml.indexOf('450 g dead') !== -1,
  '…and its own dead-weight grams, so the summary is readable before any row is');
// Every row carries the shared detail popover and is a real control, so
// Enter/Space work and the open state is announced.
assert(groupHtml.indexOf('gp-detail-pop') !== -1
  && groupHtml.indexOf('role="button" tabindex="0" aria-expanded="false"') !== -1,
  'each row embeds the shared GearItemDetail popover and is keyboard-operable');
assert(groupHtml.indexOf('Show details for Puffy Jacket') !== -1,
  'a row states what activating it does (got: '
  + (groupHtml.match(/aria-label="([^"]*)"/) || [])[1] + ')');
assert(groupHtml.indexOf('gp-em-dw-group-name">Clothing<') !== -1
  && groupHtml.indexOf('gp-em-dw-group-name">Shelter<') !== -1,
  'the category NAME is written out — the rows only ever carried an icon');

// ── A row's ICON is the ITEM's, not the CATEGORY's ─────────────────────────
// The same item showed its own emoji on the checklist tab and the default
// category glyph here (user report: "the dead weight list doesn't show the
// right icons for the items, just default ones"). The owner hands its ONE
// resolver (`GearPackCore._itemVisual`) down; the category glyph stays as the
// fallback for a caller that has none (the group header still uses it).
const icoMain = { innerHTML: '', querySelectorAll: () => [] };
context.renderGearPackDeadWeight(icoMain, {
  viewModel() {
    return {
      items: [{ name: 'Ankle Liner Socks', category: 'Clothing', weight: 30 }],
      packedKeys: { 'ankle liner socks': true },
      usedKeys: {},
      live: true,
    };
  },
  esc(value) { return String(value); },
  fmtWt(value) { return value + ' g'; },
  catIcon(cat) { return '[' + cat + ']'; },
  catOfItem(item) { return item.category; },
  catLabel(cat) { return String(cat || 'Other'); },
  catRank() { return 0; },
  norm(value) { return String(value).toLowerCase(); },
  packedHas(keys, name) { return !!keys[String(name).toLowerCase()]; },
  // The owner's resolver, standing in for GearPackCore._itemVisual.
  itemVisual(item, catKey, opts) {
    return '<img class="' + (opts && opts.cls) + '" data-visual="' + item.name + '@' + catKey + '" />';
  },
});
const icoHtml = icoMain.innerHTML;
assert(icoHtml.indexOf('data-visual="Ankle Liner Socks@Clothing"') !== -1,
  'the row resolves its icon through the owner\'s itemVisual (item first, category second)');
assert(icoHtml.indexOf('gp-em-dw-img') !== -1,
  'the image carries the row-scoped class so its size rule cannot leak');

// ── The dead-weight COMPANION + the tab's own three-action footer ───────────
// The side column has to answer the TAB's question. In Dead Weight that is not
// "how heavy is this pack" — the host stands the weight card down for this mode
// (see `GearPackWidget._refreshEditModalCompanion`) and mounts this card
// instead. Both halves are pinned here: the card's figures come from the SAME
// computation as the figures the card prints, and its one action is handed over
// rather than writing the closet itself.
const dwSummaryCtx = {
  // A FUNCTION, which is the contract both renderers take (`viewModel()`), so
  // the list and the companion read the same rows rather than one of them
  // silently falling back to the context object.
  viewModel: () => ({
    items: [
      { name: 'Down Parka', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Water Filter', category: 'Essentials', weight: 90, _ghost: true },
      { name: 'Tent 2P', category: 'Shelter', weight: 1800 },
    ],
    packedKeys: { 'down parka': true, 'rain shell': true, 'water filter': true, 'tent 2p': true },
    usedKeys: { 'down parka': false, 'water filter': false },
    live: true,
  }),
  esc: (v) => String(v == null ? '' : v),
  fmtWt: (g) => String(g) + ' g',
  catIcon: (c) => '[' + c + ']',
  catOfItem: (i) => i.category,
  catLabel: (c) => String(c),
  catRank: (c) => (c === 'Shelter' ? 0 : (c === 'Clothing' ? 1 : 5)),
  rowWeight: (i) => i.weight,
  norm: (v) => String(v).toLowerCase(),
  packedHas: (keys, n) => !!(keys && keys[String(n).toLowerCase()]),
  t: (k, fb) => fb,
  tFormat: (k, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (m, n) => String(vars[n])),
  icon: () => '<i class="ico"></i>',
  toggleButtonHtml: () => '<button class="br-card-toggle" data-tgl></button>',
  wireToggle: () => {},
  onTagCloset: () => 0,
};
const dwcHost = { innerHTML: '' };
assert(context.renderGearPackDeadWeightCompanion(dwcHost, dwSummaryCtx) === true && dwcHost.innerHTML !== '',
  'the companion paints into the side dock');
const dwcHtml = dwcHost.innerHTML;
assert(dwcHtml.indexOf('Dead Weight Breakdown') !== -1 && dwcHtml.indexOf('data-gp-dwc-card') !== -1,
  'it is a .gc-card with its own head and key, like its siblings');
assert(dwcHtml.indexOf('540 g') !== -1 && dwcHtml.indexOf('2 items unused') !== -1,
  'its totals state the SAME figures its own bars divide (450 + 90 = 540 g, two rows)');
assert(dwcHtml.indexOf('Clothing') !== -1 && dwcHtml.indexOf('Essentials') !== -1
  && dwcHtml.indexOf('Shelter') === -1,
  'only categories that CARRY dead weight get a bar — a used-only category has nothing to show');
assert(/gp-em-dwc-pct">83%</.test(dwcHtml) && /gp-em-dwc-pct">17%</.test(dwcHtml),
  'each bar states its share of the dead weight, and the shares add to 100');
assert(dwcHtml.indexOf('Update Gear Closet (Tag Low Utilization)') !== -1,
  'it offers the one action that carries the verdict into the closet');
assert(dwcHtml.indexOf('gp-em-dwc-insight') !== -1 && dwcHtml.indexOf('450 g') !== -1
  && dwcHtml.indexOf('carried for nothing') !== -1,
  'its one-line verdict names the heaviest category and its grams — the decision, with the rows below as detail');
assert(dwcHtml.indexOf('gp-em-dwc-insight') !== -1
  && dwcHtml.indexOf('1800 g') === -1,
  '…and the category it names is the one CARRYING dead weight, not the heaviest item in the pack');
// The card's totals must be the LIST's totals — one computation, two renderings.
const dwSum = context.deadWeightSummary(dwSummaryCtx.viewModel(), dwSummaryCtx);
assert(dwSum.deadG === 540 && dwSum.unusedCount === 2 && dwSum.packTotalG === 450 + 320 + 90 + 1800
  && dwSum.pct === Math.round((540 / (450 + 320 + 90 + 1800)) * 100),
  'the shared summary is the single source of both figures (deadG=' + dwSum.deadG
  + ', pct=' + dwSum.pct + ')');
assert(dwSum.unused.length === 2
  && dwSum.unused.some((row) => row.name === 'Down Parka' && row.catKey === 'Clothing')
  && dwSum.unused.every((row) => row.item && typeof row.item === 'object'),
  'the summary exposes the unused rows (name/category/weight) the PDF exports');

// THE TRIP'S WATER IS ONE ELEMENT HERE TOO (user report 2026-12-11: "shows here
// independently and with wrong values … perhaps group all the water for the trip
// into 1 single element"). The plan states ONE Water Carry as the whole load and
// the cooking/pet water as SHARES of it, so listing them as rows counted the same
// litres twice and asked the reader to judge a share as dead weight.
const wfVm = {
  items: [
    { name: 'Water Carry 3.6L', category: 'Cook & Hydration', weight: 3600, _derivedHydration: true },
    { name: 'Cook & soak water 1.8L', category: 'Cook & Hydration', weight: 1800, _derivedHydration: true },
    { name: 'Pet Water 0.8L', category: 'Companion', weight: 800, _derivedHydration: true },
    { name: 'Tent 2P', category: 'Shelter', weight: 1800 },
  ],
  packedKeys: {
    'water carry 3.6l': true, 'cook & soak water 1.8l': true,
    'pet water 0.8l': true, 'tent 2p': true,
  },
  usedKeys: { 'tent 2p': false },
  live: true,
};
const wfCtx = Object.assign({}, dwSummaryCtx, {
  // Core's plan-family classifier, stubbed to its published contract: a stored
  // plan row is a NAME with no machine key, which is why the fold reads names.
  hydKeyForName: (nm) => {
    const n = String(nm || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (n.indexOf('watercarry') === 0) return 'water';
    if (n.indexOf('cooksoakwater') === 0) return 'cookWater';
    if (n.indexOf('petwater') === 0) return 'petWater';
    return '';
  },
  viewModel: () => wfVm,
});
const wfHost = { innerHTML: '', querySelectorAll() { return []; } };
context.renderGearPackDeadWeight(wfHost, wfCtx);
const wfHtml = wfHost.innerHTML;
// THE PLAN IS ONE ROW (user request 2026-12-11: "hydratation and nutrition is a
// group with only 1 row"), so its lines are MIRRORS under the section's own row
// rather than rows of their own.
assert(wfHtml.indexOf('data-gp-dw-mirror-name="Water Carry 3.6L"') !== -1,
  'the water carry is ONE line of the plan\u2019s single row');
assert(wfHtml.indexOf('data-gp-dw-row="Water Carry 3.6L"') === -1,
  'and it is NOT a row of its own any more');
assert(wfHtml.indexOf('data-gp-dw-name="Pet Water 0.8L"') === -1
  && wfHtml.indexOf('data-gp-dw-name="Cook & soak water 1.8L"') === -1,
  'the cooking and pet water own no verdict control (got '
    + JSON.stringify((wfHtml.match(/data-gp-dw-name="[^"]+"/g) || [])) + ')');
assert((wfHtml.match(/data-gp-dw-share=/g) || []).length === 2,
  'they ride as two notes under the row that holds them');
const wfSum = context.deadWeightSummary(wfVm, wfCtx);
assert(wfSum.packTotalG === 3600 + 1800,
  'and the review\u2019s total counts the water once (got ' + wfSum.packTotalG + ' g)');
assert(!wfSum.unused.some((r) => r.name === 'Pet Water 0.8L'),
  'a share is never offered as its own dead-weight decision');

// NOT EATEN YET IS NOT "USED" (user report 2026-12-11: "don't make those
// elements automatically as USED. default should be not used in this case (all
// the hydration and nutrition) they get USED when we consume them"). A plan row
// with no verdict is the plan's carried LOAD, not a thing that earned its
// weight: it starts Unused and the reader ticks it as it is consumed. Gear keeps
// the unjudged state it always had.
const duVm = {
  items: [
    { name: 'Salted rice balls', category: 'Cook & Hydration', weight: 480, _derivedHydration: true },
    { name: 'Tent 2P', category: 'Shelter', weight: 1800 },
  ],
  packedKeys: { 'salted rice balls': true, 'tent 2p': true },
  usedKeys: {},
  live: true,
};
const duCtx = Object.assign({}, dwSummaryCtx, { viewModel: () => duVm });
const duSum = context.deadWeightSummary(duVm, duCtx);
assert(duSum.unusedCount === 1 && duSum.deadG === 480,
  'an untouched hydration/nutrition row is UNUSED, so its weight is in the review (got '
    + duSum.unusedCount + ' rows / ' + duSum.deadG + ' g)');
assert(!duSum.unused.some((r) => r.name === 'Tent 2P'),
  '…and gear nobody judged is NOT called dead weight');
const duHost = { innerHTML: '', querySelectorAll() { return []; } };
context.renderGearPackDeadWeight(duHost, duCtx);
// ONE verdict for the plan (user request 2026-12-11): the section's own row
// carries the control, its meals are the informative mirrors under it.
assert(/data-gp-dw-plan-toggle="1"[^>]*aria-pressed="false"/.test(duHost.innerHTML),
  'the plan\u2019s single row says Unused, so the first press is the one that marks the plan eaten');
assert(/data-gp-dw-mirror-name="Salted rice balls"/.test(duHost.innerHTML)
  && !/data-gp-dw-name="Salted rice balls"/.test(duHost.innerHTML),
  'the meal is a mirror, not a sixth control the reader must judge');
assert(/1 row · /.test(duHost.innerHTML),
  'and the group states it is one row (got the meta line of the review)');
assert(/data-gp-dw-name="Tent 2P" aria-pressed="true"/.test(duHost.innerHTML),
  'a gear row with no verdict keeps the unjudged state');
const duUsedVm = Object.assign({}, duVm, { usedKeys: { 'salted rice balls': true, 'tent 2p': true } });
assert(context.deadWeightSummary(duUsedVm, Object.assign({}, duCtx, { viewModel: () => duUsedVm })).unusedCount === 0,
  'an explicit "used" verdict still wins over the default');

// NOT EVERY FLAGGED ROW CAN BE TAGGED (user report: "if something was marked as
// unused but it is not in our closet we shouldn't show the update gear closet").
// A packed placeholder has no closet row, so the press has nothing to write for
// it: the summary says how many of each kind the card is looking at, and a card
// whose every flagged row is a placeholder offers no press at all.
assert(dwSum.closetUnused === 1 && dwSum.placeholderUnused === 1,
  'the summary splits the flagged rows by whether a closet row exists (got '
    + dwSum.closetUnused + ' taggable / ' + dwSum.placeholderUnused + ' placeholder)');
const ghostOnlyHost = { innerHTML: '' };
context.renderGearPackDeadWeightCompanion(ghostOnlyHost, Object.assign({}, dwSummaryCtx, {
  viewModel: () => ({
    items: [
      { name: 'Water Filter', category: 'Essentials', weight: 90, _ghost: true },
      { name: 'Tent 2P', category: 'Shelter', weight: 1800, _ghost: true },
    ],
    packedKeys: { 'water filter': true, 'tent 2p': true },
    usedKeys: { 'water filter': false, 'tent 2p': false },
    live: true,
  }),
}));
assert(ghostOnlyHost.innerHTML.indexOf('data-gp-dwc-tag-closet') === -1,
  'a card whose every unused row is a placeholder offers no closet write (got '
    + ghostOnlyHost.innerHTML.slice(0, 240) + ')');
assert(ghostOnlyHost.innerHTML.indexOf('not in your gear closet') !== -1,
  'and says why nothing is offered, instead of leaving a silent gap');

// THE OK IS CONTENT-SIZED.
//
// `.gw-confirm-btn { width:100% }` inside a `flex:1 1 auto` wrap is right for the
// CHECKLIST footer, where one CTA owns the row. Here it stretched a two-word "OK"
// across the full width beside two other buttons — a control whose size claims a
// weight of attention its label does not. Asserted on the stylesheet, because the
// defect IS a CSS declaration: a rendered-markup test cannot see a button being
// too wide.
assert(/\.gp-em-foot--ack \.gw-confirm-btn\{width:(auto|fit-content);\}/.test(stylesheetText)
  && /\.gp-em-foot--ack \.gw-confirm-wrap\{flex:0 0 auto;/.test(stylesheetText)
  && !/\.gp-em-foot--ack \.gw-confirm-btn\{width:100%;\}/.test(stylesheetText),
  'the dead-weight footer\'s OK is sized to its own label, not stretched across the row');

// THE COUNT BADGE STAYS INSIDE THE CTA.
//
// A margin-left inline chip could sit past the button's rounded edge, and its
// taller line-height left it a little off the label's centre. The label is now
// a centered flex row and the badge a fixed-height flex item within it.
assert(/\.gp-em-foot \.gw-pack-lbl\{[^}]*display:inline-flex;/.test(stylesheetText)
  && /\.gp-em-foot \.gw-pack-lbl \.gw-pp-badge\{[^}]*margin-left:0;/.test(stylesheetText)
  && /\.gp-em-foot \.gw-pack-lbl \.gw-pp-badge\{[^}]*height:1\.65em;/.test(stylesheetText),
  'the Pack/Unpack count is a centered flex item inside the CTA label, not an offset inline chip');
// THE ACTIONS FILL THE ROW.
//
// The group takes every pixel the OK does not (`flex:1 1 auto`) and the four
// controls SPLIT it evenly (`1 1 0`) — user request: "expand the buttons so they
// take the available width". Asserted on the stylesheet for the same reason as
// the OK above: a rendered-markup test cannot see a button strip leaving two
// thirds of the card empty, and that is exactly the defect.
//
// Equal BASIS (`0`), not `auto`: with `auto` each button keeps its own label's
// width and "Summary" would stay narrower than "Mark all as used", so the four
// would not read as peers. Basis `0` + `min-width:0` is also what keeps them
// shrinkable — a `0 0 auto` item cannot narrow, so a narrow footer ran the group
// under the OK.
assert(/\.gp-em-dw-acts \.gw-pack-btn\{flex:1 1 0;/.test(stylesheetText)
  && /\.gp-em-dw-acts\{[^}]*flex:1 1 auto;/.test(stylesheetText),
  'the dead-weight actions fill the width the OK leaves and split it evenly between them');
// THE TWO ACTION ROWS SHARE ONE NARROW-WIDTH LADDER.
//
// The dead-weight row and the checklist's `.gw-pp-actions` are four controls in
// a row on the same footer, so how they survive a small screen must not depend on
// which tab you are on. They used to: at 600px the dead-weight row folded into a
// four-tall column (measured 297px of footer) while the checklist row stayed one
// line (178px), and it kept its glyphs and never scrolled where the checklist row
// dropped them at 560 and scrolled at 400. The rules now name BOTH selectors.
//
// Asserted on the stylesheet because the defect IS a declaration: at 600px the
// two footers' geometry comes from these three blocks, not from the markup.
const dwLadder = (function () {
  const at = (q) => (stylesheetText.split('@media (max-width:' + q + 'px)')[1] || '').split('@media')[0];
  return { p600: at(600), p560: at(560), p400: at(400) };
}());
assert(!/\.gp-em-dw-acts\{flex-direction:column;\}/.test(dwLadder.p600),
  'the footer\'s action row no longer folds into a column at 600px while the other tab\'s stays a row');
assert(/\.gp-em-dw-acts .gw-pack-btn\{flex:1 1 0;/.test(dwLadder.p600)
  && /\.gp-em-dw-acts\{width:100%;gap:6px;\}/.test(dwLadder.p600),
  'and at 600px both rows take the same full-width, equal-column treatment');
assert(/\.gp-em-dw-acts .gw-pack-btn .gp-em-foot-ico\{display:none;\}/.test(dwLadder.p560),
  'both rows drop their decorative glyph at 560px to keep four whole labels on one line');
assert(/\.gp-em-dw-acts\{overflow-x:auto;/.test(dwLadder.p400)
  && /\.gp-em-dw-acts .gw-pack-btn\{flex:0 0 auto;padding:0 8px;\}/.test(dwLadder.p400),
  'and below 400px both rows scroll rather than truncate a label that says what it does');
assert(/\.gp-em-foot \.gw-progress-card\.gp-em-foot--ack\{[^}]*flex-wrap:nowrap;/.test(stylesheetText)
  && /\.gp-em-foot \.gw-progress-card\.gp-em-foot--ack\{[^}]*align-items:center;/.test(stylesheetText),
  'the dead-weight footer keeps every control on one vertically centered line');
assert(/\.gp-em-foot \.gw-progress-card\.gp-em-foot--ack \.gp-em-dw-acts\{[^}]*overflow-x:auto;/.test(stylesheetText),
  '…and its action pair scrolls instead of wrapping when the row runs out of width');
assert(/\.gp-em-foot \.gw-confirm-ico \.gp-em-dw-state-ico\{[^}]*margin-right:0;/.test(stylesheetText),
  'the OK\'s checkmark takes the button\'s own gap, not the toggle\'s 4px margin on top of it');
// On a phone the SAME `width:auto` is overridden back to full width by the
// ≤600px block, which comes later at equal specificity — a full-width target is
// the right answer at 320px. The order is load-bearing, so it is pinned: the
// desktop rule must not be given enough specificity to survive the media block.
const phoneBlock = (stylesheetText.split('@media (max-width:600px)')[1] || '').split('@media')[0];
assert(/\.gp-em-foot \.gw-confirm-btn\{width:100%;\}/.test(phoneBlock),
  '…except on a phone, where the full-width target is the right answer');
// THE CHECKLIST CARD STACKS BEFORE ITS ACTIONS ARE SQUEEZED.
//
// Its CTA keeps its content width (`flex:0 0 auto`, ~299px of nowrap label) while
// the column beside it is `flex:1` with a ZERO basis — and a zero-basis item takes
// no share of an overflow, so nothing yields and the action row gets the
// remainder: 61px per button at 640px, 7-9 wrapped lines and an ellipsised label.
// The card stacks at 768px instead — the squeeze reaches further than the 640px
// case: at 700px the same buttons get 76px and nine wrapped lines, and "Unpack
// All" still ellipsises. The ack card is excluded — its 82px OK leaves its row
// 484px at 640px, and stretching it would undo the content-sized OK pinned above.
const p768 = (stylesheetText.split('@media (max-width:768px)')[1] || '').split('@media')[0];
assert(/\.gw-progress-card:not\(\.gp-em-foot--ack\)\{[^}]*grid-template-columns:minmax\(64px,1fr\) auto minmax\(150px,1fr\)/.test(p768),
  'the checklist card keeps ONE row at 768px — the progress column shrinks so the four controls fit');
assert(!/\.gp-em-foot--ack\{/.test(p768),
  '…and never as a TARGET, only as the :not() exclusion — the ack card keeps its content-sized OK above 600px');
// The footer: three controls about THIS tab, the two read-only reports, and
// every write handed over.
const dwFootHost = makeFooterNode(['Rain Shell']);
let markedAll = 0;
const listChanges = [];
const dwFootCtx = Object.assign({}, dwSummaryCtx, {
  mode: 'deadweight',
  onMarkAllUsed() { markedAll++; return 2; },
  onListChange(why) { listChanges.push(why); },
  onConfirm() {},
  refresh() {},
});
context.renderGearPackEditFooter(dwFootHost, dwFootCtx);
const dwFootHtml2 = dwFootHost.innerHTML;
assert(dwFootHtml2.indexOf('data-gp-dw-filter') !== -1
  && dwFootHtml2.indexOf('data-gp-dw-mark-all') !== -1
  && dwFootHtml2.indexOf('Show unused only') !== -1
  && dwFootHtml2.indexOf('Mark all as used') !== -1
  && dwFootHtml2.indexOf('data-gw-confirm') !== -1,
  'the dead-weight footer offers the filter, the bulk clear and the acknowledgement');
assert(dwFootHtml2.indexOf('data-gw-pack-all') === -1 && dwFootHtml2.indexOf('data-gw-unpack-all') === -1
  && dwFootHtml2.indexOf('gw-pp-track') === -1
  && dwFootHtml2.indexOf('data-gw-summary') === -1
  && dwFootHtml2.indexOf('data-gw-load-map') === -1,
  '…and none of the checklist\'s bulk writers — nor the two reports, which live in the header now');
// The row wrapper is still `.gw-progress-card` — it is the footer's LAYOUT row
// (the checklist's progress card and this tab's three controls share one flex
// row), and it carries no track and no caption here.
assert(dwFootHtml2.indexOf('gp-em-foot--ack') !== -1,
  'the acknowledgement row keeps its layout wrapper, without the card it does not caption');
dwFootHost.querySelector('[data-gp-dw-mark-all]').fn({ stopPropagation() {} });
assert(markedAll === 1, 'Mark all as used writes through the host (the used-state owner), never from here');
dwFootHost.querySelector('[data-gp-dw-filter]').fn({ stopPropagation() {} });
assert(listChanges.length === 2 && listChanges[0] === 'markAllUsed' && listChanges[1] === 'filter'
  && dwFootHost.innerHTML.indexOf('Show all items') !== -1,
  'BOTH controls ask the host for one repaint, saying which one it was, and the filter relabels itself from its own state (got '
  + JSON.stringify(listChanges) + ')');
// The reports are no longer rendered HERE at all, so there is no button to
// bind and no handler to press: a query for either selector finds nothing.
// Opening a dialog is the header cluster's job (its `onAction` contract), not
// a footer bind, so this footer can never repaint or write from a report.
const dwRep1 = dwFootHost.querySelector('[data-gw-summary]');
const dwRep2 = dwFootHost.querySelector('[data-gw-load-map]');
assert(dwRep1 === null && dwRep2 === null,
  'the deadweight footer renders no report button — the header cluster owns them');
assert(listChanges.length === 2,
  'with no report button to press, the host is never asked for a repaint from here — read-only in both directions');
// The summary tab is READ-ONLY, so it must not inherit this tab's writers: a
// bulk clear sitting under a report that cannot be acted on is a button that
// changes the world from a screen that says "here is what happened".
const summaryFootHost = makeFooterNode(['Rain Shell']);
context.renderGearPackEditFooter(summaryFootHost, Object.assign({}, dwSummaryCtx, {
  mode: 'summary',
  onMarkAllUsed() { throw new Error('the summary tab must not be handed a writer'); },
  onListChange() {},
  onConfirm() {},
  refresh() {},
}));
assert(summaryFootHost.innerHTML.indexOf('data-gp-dw-mark-all') === -1
  && summaryFootHost.innerHTML.indexOf('data-gp-dw-filter') === -1,
  'the summary tab\'s footer is an acknowledgement of THIS trip, not this review\'s writers (mark-all: '
  + (summaryFootHost.innerHTML.indexOf('data-gp-dw-mark-all') !== -1)
  + ', filter: ' + (summaryFootHost.innerHTML.indexOf('data-gp-dw-filter') !== -1) + ')');
// …and it is view state, not a stored preference.
assert(!/td_gp_dw_filter/.test(fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8')),
  'the filter is NOT a new td_* key — a persisted filter would outlive the review');

// A row carries the badges its OWNER gives it — including the purple
// NOT-IN-CLOSET one a packed placeholder earns — because the dead-weight review
// is where that fact matters most (weight the reader has never even bought). The
// module asks; it never decides.
const badgeCtx = Object.assign({}, dwSummaryCtx, {
  mode: 'deadweight',
  rowBadges(item) {
    return item && item._ghost
      ? { html: '<span class="gp-badge gp-badge-missing"><span class="gop-b-miss-ico"></span> NOT IN CLOSET</span>', cls: ' gp-item-missing' }
      : { html: '', cls: '' };
  },
});
const badgeHost = makeNode('div', false);
context.renderGearPackDeadWeight(badgeHost, badgeCtx);
const badgeRows = badgeHost.innerHTML;
assert(badgeRows.indexOf('gp-badge-missing') !== -1,
  'a packed placeholder row carries the owner\'s purple NOT-IN-CLOSET badge');
assert(badgeRows.indexOf('gp-em-dw-name">Water Filter</span><span class="gp-badge') !== -1,
  'the badge sits directly beside the item NAME, where the reader is already looking');
// …and it stays THERE, on the left. The name used to carry `flex:1`, so it
// absorbed the whole leftover width and every badge was pushed to the far side
// of the row, reading as a column of its own rather than as a property of the
// item. What grows is now the CLUSTER; the name shrinks inside it first.
assert(/\.gp-em-dw-label\{flex:1;min-width:0;display:flex;align-items:center;gap:6px;\}/.test(stylesheetText),
  'the name and its badges share one growing, left-aligned cluster');
assert(/\.gp-em-dw-name\{flex:0 1 auto;/.test(stylesheetText),
  '…and the name inside it shrinks before the badge does, ellipsis and all');
// Stated HERE rather than inherited: `.gp-badge { flex-shrink:0 }` ships in the
// detail popover's stylesheet, and a row that depends on another module's CSS
// for its own layout is a row that loses its badge the day that module moves.
assert(/\.gp-em-dw-label>\.gp-badge\{flex:0 0 auto;\}/.test(stylesheetText),
  'the badge never shrinks out of existence, however narrow the row gets');
context.renderGearPackDeadWeight(badgeHost, Object.assign({}, dwSummaryCtx, { mode: 'deadweight' }));
assert(badgeHost.innerHTML.indexOf('gp-badge-missing') === -1,
  '…and an owned row carries no NOT-IN-CLOSET badge (an empty owner verdict prints nothing, not a gap)');
// No seam, no badge — and no crash. A caller that has no badge rule must still be
// able to render this list.
context.renderGearPackDeadWeight(badgeHost, Object.assign({}, dwSummaryCtx, { mode: 'deadweight' }));
assert(badgeHost.innerHTML.indexOf('Down Parka') !== -1 && badgeHost.innerHTML.indexOf('gp-badge') === -1,
  'a context without the badge rule renders the same list, unbadged and unbroken');

// ── "Mark it Worn" is only offered where it can happen ───────────────────────
// The dead-weight hint is one sentence for every flagged row, and it told a
// plan-calculated Water Carry to "mark it Worn" — a control a consumable does
// not have (user request). The summary answers whether the row can be worn, so
// the chip does not have to guess.
const wearVm = {
  items: [
    { name: 'Water Carry 0.4L', category: 'Cook & Hydration', weight: 400, weightType: 'consumable' },
    { name: 'Quilt', category: 'Sleep', weight: 500, weightType: 'carry' },
  ],
  packedKeys: { 'water carry 0.4l': true, quilt: true },
  usedKeys: { 'water carry 0.4l': false, quilt: false },
};
const wearCtx = {
  norm: (v) => String(v || '').toLowerCase(),
  packedHas: (keys, n) => !!(keys && keys[String(n || '').toLowerCase()]),
};
const wearSum = context.deadWeightSummary(wearVm, wearCtx);
assert(wearSum.worst.some((w) => w.name === 'Quilt' && w.wornable === true)
  && wearSum.worst.some((w) => w.name === 'Water Carry 0.4L' && w.wornable === false),
  'the heaviest-unused row states whether it can be worn — false for a consumable, true for gear');
// The OWNER's resolver wins when it is handed over, so a name the item cannot
// classify is still answered by the same Counts-As the row's toggle uses.
// The seam is asked PER ROW and its answer is taken as given (no item-field
// second opinion), so the fixture flips the gear row to "cannot be worn" to
// prove the caller's answer is the one that lands.
const seamSum = context.deadWeightSummary(wearVm, Object.assign({}, wearCtx, { canWear: (item) => item.name !== 'Quilt' }));
assert(seamSum.worst.some((w) => w.name === 'Quilt' && w.wornable === false)
  && seamSum.worst.some((w) => w.name === 'Water Carry 0.4L' && w.wornable === true),
  'a caller-supplied wornable answer overrides the item-field fallback');

// ── The tagging toast says BOTH numbers ───────────────────────────────────────
// It shipped printing a literal "{n}", because the call passed the variables as
// a THIRD argument to the LOOKUP helper — so every user saw the placeholder
// where the count should be. And it had no way to mention the rows it could not
// tag: a packed placeholder has no closet row, so "3 items tagged" answered a
// question nobody asked while the user's own skipped flags went unmentioned.
const toastT = (k, fb) => fb;
const toastTFormat = (k, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (m, n) => String(vars[n]));
const plainToast = context.closetTagToastBody(toastT, toastTFormat, { tagged: 3, notInCloset: 0 });
assert(plainToast.indexOf('{n}') === -1 && plainToast.indexOf('3 items tagged') !== -1,
  'the toast states the number it actually tagged — no unresolved placeholder (got: ' + plainToast + ')');
const mixedToast = context.closetTagToastBody(toastT, toastTFormat, { tagged: 3, notInCloset: 2 });
assert(mixedToast.indexOf('{n}') === -1 && mixedToast.indexOf('3 items tagged') !== -1,
  '…even when there is something to report as well');
assert(mixedToast.indexOf('2') !== -1 && /not in your closet/.test(mixedToast)
  && /skipped/.test(mixedToast),
  'and it NAMES the rows it could not tag, and why: ' + mixedToast);
assert(/add them there/.test(mixedToast),
  '…with the way out, because "skipped" alone is a dead end for the reader');
assert(context.closetTagToastBody(toastT, toastTFormat, { tagged: 0, notInCloset: 4 }).indexOf('skipped') !== -1,
  'a press that tagged NOTHING still reports the four it skipped — the interesting number, not a bare 0');
assert(context.closetTagToastBody(toastT, toastTFormat, { tagged: 2, notInCloset: 0 }).indexOf('skipped') === -1,
  'and the skip clause appears ONLY when there is something to skip (no "0 skipped" noise)');
// …and a press that tagged NOTHING says that, then states the number it skipped
// and why (user request: "we need to explain in the toast how many elements were
// not updated and why").
const nothingToast = context.closetTagToastBody(toastT, toastTFormat, { tagged: 0, notInCloset: 2 });
assert(/No closet items were tagged/.test(nothingToast) && /2 flagged item\(s\)/.test(nothingToast)
  && /not in your closet/.test(nothingToast) && /skipped/.test(nothingToast),
  'a press that tagged nothing states that, then the count it skipped and the reason (got: '
    + nothingToast + ')');
// A plan-derived row (Water Carry / Electrolyte Tabs) is untaggable for a
// DIFFERENT reason than a placeholder: the Hydration & Nutrition plan calculates
// it, so "add it to your closet" is advice nobody can follow (user request: the
// toast must say why a water row from the meal planner cannot be tagged).
const planToast = context.closetTagToastBody(toastT, toastTFormat, { tagged: 0, notInCloset: 0, planDerived: 2 });
assert(/No closet items were tagged/.test(planToast) && /Hydration & Nutrition plan/.test(planToast)
  && /2 row\(s\)/.test(planToast) && /cannot be tagged/.test(planToast),
  'a plan-calculated row is explained by the PLAN, not by a missing closet entry (got: ' + planToast + ')');
assert(context.closetTagToastBody(toastT, toastTFormat, { tagged: 2, notInCloset: 0, planDerived: 0 })
  .indexOf('Hydration & Nutrition plan') === -1,
  '…and that clause appears only when the press actually met one');

// The button reads the RESULT object, not a bare count.
const tagHost = makeNode('div', false);
const taggedClicks = [];
// The module reaches the toast through `window`, and the harness runs it with
// no window — so one is installed for this case and removed after, rather than
// leaving a global behind for the next case to trip over.
const hadWindow = Object.prototype.hasOwnProperty.call(context, 'window');
const savedWindow = context.window;
context.window = {
  globalShowToast: function (title, body) { taggedClicks.push({ title: title, body: body }); },
};
context.renderGearPackDeadWeightCompanion(tagHost, Object.assign({}, dwSummaryCtx, {
  onTagCloset() { return { tagged: 2, notInCloset: 1 }; },
}));
const tagBtnNode = tagHost.querySelector('[data-gp-dwc-tag-closet]');
((tagBtnNode._events || {}).click || [])[0]({ stopPropagation() {} });
assert(taggedClicks.length === 1 && taggedClicks[0].body.indexOf('{n}') === -1
  && taggedClicks[0].body.indexOf('skipped') !== -1,
  "the card's own press toasts the same two numbers (got: "
  + (taggedClicks[0] ? taggedClicks[0].body : 'no toast') + ')');
// `textContent`, not `innerHTML`: the press rewrites the label as TEXT (the
// right boundary for a label), so reading innerHTML here would assert on markup
// the button never had.
assert(/2 Items Tagged in Closet/.test(String(tagBtnNode.textContent || '')),
  'and the button label carries the count, formatted (label: '
  + tagBtnNode.textContent + ')');
if (hadWindow) context.window = savedWindow; else delete context.window;

// ── ORDER IS A LAYOUT, and the default is the CHECKLIST's order ─────────────
// Two failures in one control, both user-visible:
//   1. The default order sorted each group A–Z, so this tab listed the same bag
//      in a different order than the gear checklist beside it ("Ankle Socks,
//      Down Parka" against the checklist's "Down Parka, Ankle Socks"). The
//      checklist's order is its own item list walked in order — it does not sort
//      names — so "the same order as the checklist" means NO sort inside a group.
//   2. Sorting BY WEIGHT kept the category sections, so the heaviest rows were
//      still printed group by group: twenty rows of headers between the reader
//      and the two that answer the question. Weight order is one flat list.
const orderHost = makeNode('div', false);
const orderCtx = Object.assign({}, dwSummaryCtx, {
  mode: 'deadweight',
  // Deliberately NOT alphabetical and NOT weight-ordered: this is the checklist's
  // own sequence, and any sort the renderer applies will visibly reorder it.
  viewModel: () => ({
    items: [
      { name: 'Down Parka', category: 'Clothing', weight: 450 },
      { name: 'Ankle Liner Socks', category: 'Clothing', weight: 30 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Tent 2P', category: 'Shelter', weight: 1800 },
      { name: 'Water Filter', category: 'Essentials', weight: 90 },
    ],
    packedKeys: {
      'down parka': true, 'ankle liner socks': true, 'rain shell': true,
      'tent 2p': true, 'water filter': true,
    },
    usedKeys: { 'down parka': false, 'water filter': false },
    live: true,
  }),
  catRank: (c) => (c === 'Shelter' ? 0 : (c === 'Essentials' ? 1 : 5)),
});
context.deadWeightFilterReset();
context.renderGearPackDeadWeight(orderHost, orderCtx);
const byCategory = orderHost.innerHTML;
const order = (html, name) => html.indexOf('>' + name + '<');
assert(byCategory.indexOf('gp-em-dw-group-name">Clothing<') !== -1
  && byCategory.indexOf('gp-em-dw-group-name">Shelter<') !== -1,
  'by category: the rows are still grouped under their category headers');
assert(order(byCategory, 'Shelter') < order(byCategory, 'Essentials')
  && order(byCategory, 'Essentials') < order(byCategory, 'Clothing'),
  "...and the GROUPS follow the owner's category rank (Shelter 0, Essentials 1, Clothing 5)");
assert(order(byCategory, 'Down Parka') < order(byCategory, 'Ankle Liner Socks')
  && order(byCategory, 'Ankle Liner Socks') < order(byCategory, 'Rain Shell'),
  '…and inside a group the rows are in the CHECKLIST\'s order, not A–Z and not by weight');
assert(/aria-pressed="false"/.test(byCategory) && byCategory.indexOf('Sort by weight') !== -1,
  'the control offers the other order and says which one is on');

context.deadWeightToggleSort();
context.renderGearPackDeadWeight(orderHost, orderCtx);
const byWeight = orderHost.innerHTML;
assert(byWeight.indexOf('gp-em-dw-group-name') === -1 && byWeight.indexOf('gp-em-dw-group-hd') === -1,
  'by weight: the category sections are GONE, not just reordered');
assert(byWeight.indexOf('gp-em-dw-group-rows') !== -1
  && byWeight.indexOf('gp-em-dw-row') !== -1,
  '…leaving one plain list of the same rows');
assert(order(byWeight, 'Tent 2P') < order(byWeight, 'Down Parka')
  && order(byWeight, 'Down Parka') < order(byWeight, 'Rain Shell')
  && order(byWeight, 'Rain Shell') < order(byWeight, 'Water Filter')
  && order(byWeight, 'Water Filter') < order(byWeight, 'Ankle Liner Socks'),
  '…ordered heaviest first across the categories (1800 > 450 > 320 > 90 > 30)');
assert(/aria-pressed="true"/.test(byWeight) && byWeight.indexOf('Sort by category') !== -1,
  'and the control now offers the category order back');
// A cleared item does not jump the queue in weight order — it simply stops
// being heavy, which is the honest consequence of the flag being gone.
// Still in weight order here — the point is that clearing every flag does not
// REORDER anything, which is only observable in the order that sorts at all.
context.renderGearPackDeadWeight(orderHost, Object.assign({}, orderCtx, {
  viewModel: () => ({
    items: orderCtx.viewModel().items,
    packedKeys: orderCtx.viewModel().packedKeys,
    usedKeys: {},
    live: true,
  }),
}));
assert(order(orderHost.innerHTML, 'Tent 2P') < order(orderHost.innerHTML, 'Down Parka')
  && order(orderHost.innerHTML, 'Down Parka') < order(orderHost.innerHTML, 'Ankle Liner Socks'),
  'with nothing flagged, weight order is unchanged — the flag never reordered the list');
context.deadWeightToggleSort();
context.deadWeightFilterReset();

// The list honours the filter, and says so when the filter is what emptied it.
const dwListHost = makeNode('div', false);
const listCtx = Object.assign({}, dwSummaryCtx, { mode: 'deadweight', filterUnused: () => false });
context.renderGearPackDeadWeight(dwListHost, listCtx);
const allRows = dwListHost.innerHTML;
assert(allRows.indexOf('Down Parka') !== -1 && allRows.indexOf('Rain Shell') !== -1
  && allRows.indexOf('>Tent 2P<') !== -1,
  'unfiltered, the list shows used and unused rows alike (Rain Shell: '
  + (allRows.indexOf('Rain Shell') !== -1) + ')');
assert(allRows.indexOf('data-gp-dw-sort') !== -1,
  'and offers the order control as a real button (label now lives on the weight-order variant: '
  + allRows.indexOf('data-gp-dw-sort') + ')');
// The filter narrows the ROWS, not the FACTS: the card beside the list keeps
// describing the whole pack, so filtering must not change what it says — the
// group headers still count what they counted.
assert(allRows.indexOf('gp-em-dw-sum') === -1 && allRows.indexOf('gp-em-dwc-sum') === -1,
  'the list states no totals of its own — the card beside it does, and only it');
const filteredCtx = Object.assign({}, dwSummaryCtx, { mode: 'deadweight', filterUnused: () => true });
context.renderGearPackDeadWeight(dwListHost, filteredCtx);
const filteredRows = dwListHost.innerHTML;
assert(filteredRows.indexOf('Down Parka') !== -1 && filteredRows.indexOf('Water Filter') !== -1
  && filteredRows.indexOf('Rain Shell') === -1 && filteredRows.indexOf('Tent 2P') === -1,
  'with the filter on, only the flagged rows are listed (got Rain Shell: '
  + (filteredRows.indexOf('Rain Shell') !== -1) + ', Tent 2P: '
  + (filteredRows.indexOf('Tent 2P') !== -1) + ')');
assert(filteredRows.indexOf('Shelter') === -1,
  'and a group with nothing flagged states nothing at all rather than an empty header');
assert(filteredRows.indexOf('gp-em-dw-sum') === -1,
  'and it still states none of them while the filter narrows the rows');
// The footer owns the flag, the list asks — one flag, read through one seam. If
// these were two copies the footer could read "show all" while the list showed
// something else, which is the failure this pins.
context.deadWeightFilterReset();
context.renderGearPackDeadWeight(dwListHost, listCtx);
assert(dwListHost.innerHTML.indexOf('Rain Shell') !== -1, 'the shared flag starts OFF, so the list starts unfiltered');
dwFootHost.querySelector('[data-gp-dw-filter]').fn({ stopPropagation() {} });
context.renderGearPackDeadWeight(dwListHost, Object.assign({}, dwSummaryCtx, { mode: 'deadweight' }));
assert(dwListHost.innerHTML.indexOf('Rain Shell') === -1
  && dwListHost.innerHTML.indexOf('Down Parka') !== -1,
  'the press the footer took is the state the list reads — one flag, not two');
context.deadWeightFilterReset();

// ─── ONE OPEN-ROW CLASS, ONE WRITER ─────────────────────────────────────────
//
// A Dead Weight row's open state is a single fact, and it used to have two
// names: the widget's popover function marked the row it opened with
// `popover-open` while THIS module marked the same row `dw-open` beside it. Two
// modules wrote two classes for one fact, and the readers split — the highlight
// read `dw-open`, the reveal and the z-index isolation read `popover-open`. That
// is precisely the shape where a row highlights without opening, or opens
// without a highlight.
//
// The collapse is not "rename one class": it is that the OPEN STATE has one
// owner. `onRowDetails` is the widget's `_openRowDetailPop`, it is the only
// writer, and this module now DELEGATES to it and reads the state back instead
// of deciding it a second time.
const codeOnly = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const modalCode = codeOnly(modalSrc);
const widgetCode = codeOnly(fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8'));

assert(/var GP_ROW_OPEN_CLS = 'popover-open';/.test(modalCode),
  "the modal names the one open-row class once (got "
  + (modalCode.match(/GP_ROW_OPEN_CLS = '([^']+)'/) || [])[1] + ')');
// ONE definition of the name. A second literal anywhere is a second thing to
// keep in step with the widget, which is how the pair diverged in the first
// place; every read and write here must go through the constant.
const literalCount = (modalCode.match(/'popover-open'/g) || []).length;
assert(literalCount === 1,
  'and the literal appears exactly once in its code — every use goes through the name (got '
  + literalCount + ')');
assert(modalCode.indexOf('dw-open') === -1,
  'the parallel class is gone from the module\'s code, not merely unused');
// The class the modal keys on has to be the class the widget WRITES. A rename
// on either side throws nothing and silently unhooks the highlight from the
// popover, so the two sources are compared here rather than trusted.
const widgetWriter = widgetCode.match(/classList\.add\('([a-z\-]+)'\)/g) || [];
assert(widgetWriter.indexOf("classList.add('popover-open')") !== -1,
  'GearPackWidget is still the row-open WRITER (found: ' + widgetWriter.join(', ') + ')');
assert(widgetCode.indexOf('dw-open') === -1,
  'and the widget never learned the parallel class');
// The injected stylesheet states the same contract for THIS row shape: the
// Dead Weight rows are not `.gp-item`, so the widget's own reveal rule does not
// reach them and these three rules are it.
assert(stylesheetText.indexOf('.gp-em-dw-row.popover-open{border-color') !== -1,
  'the open-row HIGHLIGHT is keyed on the shared class');
assert(stylesheetText.indexOf('.gp-em-dw-row.popover-open .gp-detail-pop{display:block;}') !== -1
  && stylesheetText.indexOf('.gp-em-dw-row.popover-open .gp-detail-pop[hidden]{display:none;}') !== -1,
  'and so are the REVEAL and its `hidden` companion');
assert(stylesheetText.indexOf('dw-open') === -1,
  'the stylesheet carries no second class for one state');

function makeDwRow() {
  const cls = new Set();
  const attrs = {};
  const pop = { hidden: true };
  const row = { pop, cls, attrs };
  row.classList = {
    add(c) { cls.add(c); },
    remove(c) { cls.delete(c); },
    contains(c) { return cls.has(c); },
    toggle(c, force) {
      const on = force === undefined ? !cls.has(c) : !!force;
      if (on) cls.add(c); else cls.delete(c);
      return on;
    },
  };
  row.setAttribute = (k, v) => { attrs[k] = String(v); };
  row.getAttribute = (k) => (attrs[k] === undefined ? null : attrs[k]);
  row.addEventListener = (t, fn) => { if (t === 'click') row.click = fn; };
  row.querySelector = (sel) => (sel === '.gp-detail-pop' ? pop : null);
  return row;
}
const listMain = (rows) => ({
  innerHTML: '',
  querySelectorAll: (sel) => (sel === '[data-gp-dw-row]' ? rows : []),
});

// ── HOSTED (the app): the module delegates and writes NO class ──────────────
const hostedRows = [makeDwRow(), makeDwRow()];
const hostCalls = [];
context.renderGearPackDeadWeight(listMain(hostedRows), Object.assign({}, dwSummaryCtx, {
  mode: 'deadweight',
  onRowDetails(row) { hostCalls.push(row); return false; },
}));
assert(typeof hostedRows[0].click === 'function',
  'the rows are wired for a real click (the fixture reaches the wiring)');
hostedRows[0].click({ stopPropagation() {} });
assert(hostCalls.length === 1 && hostCalls[0] === hostedRows[0],
  'a hosted row hands its open state to the widget\'s popover function (calls: ' + hostCalls.length + ')');
assert(hostedRows[0].cls.size === 0,
  'and writes NO row class of its own — the owner does that (got ['
  + Array.from(hostedRows[0].cls).join(',') + '])');
assert(hostedRows[0].attrs['aria-expanded'] === 'false',
  'the announcement is READ BACK off the row, so a host that declines to open cannot leave it lying (got '
  + hostedRows[0].attrs['aria-expanded'] + ')');

// …and when the owner DOES open the row, the aria follows the one class it
// wrote — not this module's guess about the click.
const openingRows = [makeDwRow(), makeDwRow()];
context.renderGearPackDeadWeight(listMain(openingRows), Object.assign({}, dwSummaryCtx, {
  mode: 'deadweight',
  onRowDetails(row) { row.classList.add('popover-open'); row.pop.hidden = false; return false; },
}));
openingRows[0].click({ stopPropagation() {} });
assert(openingRows[0].attrs['aria-expanded'] === 'true',
  'an opened row announces itself from the owner\'s class (got '
  + openingRows[0].attrs['aria-expanded'] + ')');
assert(openingRows[1].attrs['aria-expanded'] === 'false',
  'and its neighbour does not');

// ── STANDALONE (unit mounts with no host): the SAME class, never a second ──
const soloRows = [makeDwRow(), makeDwRow()];
context.renderGearPackDeadWeight(listMain(soloRows), Object.assign({}, dwSummaryCtx, { mode: 'deadweight' }));
soloRows[1].click({ stopPropagation() {} });
assert(soloRows[1].cls.has('popover-open') && soloRows[1].pop.hidden === false
  && soloRows[1].attrs['aria-expanded'] === 'true',
  'with no host the module performs the same transition on the same class');
assert(soloRows[1].cls.size === 1,
  'and puts exactly ONE class on the row (got [' + Array.from(soloRows[1].cls).join(',') + '])');
soloRows[0].click({ stopPropagation() {} });
assert(!soloRows[1].cls.has('popover-open') && soloRows[1].pop.hidden === true
  && soloRows[1].attrs['aria-expanded'] === 'false',
  'opening another row closes the first through that one class');
soloRows[0].click({ stopPropagation() {} });
assert(!soloRows[0].cls.has('popover-open') && soloRows[0].pop.hidden === true
  && soloRows[0].attrs['aria-expanded'] === 'false',
  'and clicking an open row closes it — the reveal and the marker move together');

const failedController = context.createGearPackEditModalController({});
const failedSlot = { id: 'card' };
const oldDocument = context.document;
context.document = { body: null, createElement() { return makeNode('div', false); } };
assert(failedController.open({ slot: failedSlot }) === false && failedController.isOpen() === false,
  'rolls back the session when the host cannot be mounted');
context.document = oldDocument;

/* ── BREAKDOWN COLUMN COLLAPSE (user request: make `.gp-em-side` collapsible /
   expandable, like the Active Trip sidebar, and expanded by default for new
   users). The collapse is real chrome: a chevron in the column and a right-edge
   tab when it is gone, with the choice persisted per reader. These assertions
   press the controls, so a stylesheet that hides the column without a way back
   (or a button with no listener) fails here. */
assert(styleNode.textContent.indexOf('.gp-em-body.td-side-drawer-layout--right') !== -1,
  'the breakdown uses the canonical right-side SideDrawer layout');
assert(modalSrc.indexOf('gp-em-body td-side-drawer-layout td-side-drawer-layout--right') !== -1
  && modalSrc.indexOf('gp-em-side td-side-drawer') !== -1,
  'the breakdown column is the shared SideDrawer component');
assert(styleNode.textContent.indexOf('.gp-em-side-expand[hidden]{display:none;}') !== -1,
  'the expand tab keeps the JS-driven hidden authoritative');
assert(styleNode.textContent.indexOf('.gp-em[data-gp-em-mode="packmap"] .gp-em-side-expand') !== -1,
  'report stages hide the expand tab — it would open nothing there');
assert(modalSrc.indexOf('data-gp-em-side-collapse') !== -1
  && modalSrc.indexOf('data-gp-em-side-expand') !== -1,
  'the dialog renders both halves of the collapse control');
assert(modalSrc.indexOf('td_gp_em_side_collapsed') !== -1,
  'the choice is persisted under its own key');
assert(modalSrc.indexOf('aria-controls="gp-em-side"') !== -1,
  'both controls name the region they show/hide');

const _sideStore = {};
context.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(_sideStore, k) ? _sideStore[k] : null; },
    setItem(k, v) { _sideStore[k] = String(v); },
  },
};
const sideController = context.createGearPackEditModalController({
  header() { return { title: 'Gear Checklist', breakdownLabel: 'Pack breakdown' }; },
  modeState() { return { edit: true, deadweight: true, summary: true, def: 'edit' }; },
  renderMode() {},
  onContentChange() {},
});
assert(sideController.open({ slot: { id: 'side-card' } }) === true,
  'opens the dialog so the collapse can be driven');
const sideHost = sideController.element();
assert(sideHost._sideCollapse && sideHost._sideExpand,
  'both controls exist in the mounted markup');
assert(sideHost.classList.contains('gp-em--side-collapsed') === false
  && sideHost._sideExpand.hidden === true
  && sideHost._sideCollapse.getAttribute('aria-expanded') === 'true',
  'a reader with no stored choice opens EXPANDED (user request: expanded by default for new users)');
sideHost._sideCollapse._events.click[0]({ stopPropagation() {} });
assert(sideHost.classList.contains('gp-em--side-collapsed') === true
  && sideHost._sideExpand.hidden === false
  && sideHost._sideCollapse.getAttribute('aria-expanded') === 'false',
  'pressing the chevron collapses the column and flips aria-expanded');
assert(_sideStore['td_gp_em_side_collapsed'] === 'true',
  'the collapse is persisted (got ' + _sideStore['td_gp_em_side_collapsed'] + ')');
sideController.close();
sideController.open({ slot: { id: 'side-card-2' } });
const sideHostAgain = sideController.element();
assert(sideHostAgain.classList.contains('gp-em--side-collapsed') === true
  && sideHostAgain._sideExpand.hidden === false,
  'reopening hydrates the stored collapse');
sideHostAgain._sideExpand._events.click[0]({ stopPropagation() {} });
assert(sideHostAgain.classList.contains('gp-em--side-collapsed') === false
  && _sideStore['td_gp_em_side_collapsed'] === 'false',
  'pressing the edge tab expands again and records that choice');
sideController.close();
// A fresh account starts expanded again — the default, not the last reader's
// choice (the account-boundary wipe removes the key for exactly this case).
delete _sideStore['td_gp_em_side_collapsed'];
sideController.open({ slot: { id: 'side-card-3' } });
const sideHostFresh = sideController.element();
assert(sideHostFresh.classList.contains('gp-em--side-collapsed') === false,
  'an absent key means expanded for the next reader');
sideController.close();
delete context.window;

console.log(`GearPackEditModal.tests.js: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;

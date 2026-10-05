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

const styleNode = makeNode('style', false);
const styleDoc = { head: { appendChild(node) { styleNode.id = node.id; styleNode.textContent = node.textContent; } }, createElement() { return makeNode('style', false); } };
assert(context.injectGearPackEditModalStyles(styleDoc) === true
  && styleNode.id === 'gp-edit-modal-styles'
  && styleNode.textContent.indexOf('.gp-em-dw-row') !== -1,
  'injects the modal stylesheet, including Dead Weight layout rules');

// `rowNames` may be plain strings (an OWNED row, `data-gp-item`) or
// `{ name, missing: true }` (a "not in closet" recommendation row, which
// carries `data-gp-missing` instead). Both are list rows and both are packable
// by clicking their checkbox, so the footer must caption both.
function makeFooterNode(rowNames) {
  const controls = {
    '[data-gw-summary]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-pack-all]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-unpack-all]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-confirm]': { addEventListener(type, fn) { this.fn = fn; } },
    '[data-gw-load-map]': { addEventListener(type, fn) { this.fn = fn; } },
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
    querySelector(selector) { return controls[selector] || null; },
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
footer.controls['[data-gw-summary]'].fn({ stopPropagation() {} });
footer.controls['[data-gw-confirm]'].fn({ stopPropagation() {} });
assert(packedNames && packedNames.length === 2 && packedNames[0] === 'Tent' && packedNames[1] === 'Stove',
  'Pack All delegates the deduplicated visible-row universe to the canonical adapter');
assert(summaryOpened === 1 && confirmed === 1 && refreshes === 3,
  'footer actions delegate mutations and refresh the modal after pack, unpack, and confirm');

// ── The footer's Load-Map button and the view it opens are ONE name ────────
// Reported state: the button said "Load Map" and the view it opened was titled
// "Pack Load Map", so the same surface had two names and the shorter one hid
// what it did. The button's label is the modal's own title, so the label is
// asserted against that title's dictionary value rather than a literal.
const i18nDictText = fs.readFileSync(path.join(__dirname, '../../../js/i18n-dict.mjs'), 'utf8');
function dictValue(key) {
  const match = i18nDictText.match(new RegExp("'" + key + "': '([^']*)'"));
  return match ? match[1] : null;
}
const loadMapButton = /data-gw-load-map="1"[\s\S]*?<span class="gw-pack-lbl">([^<]*)<\/span>/.exec(footer.innerHTML);
assert(!!loadMapButton && loadMapButton[1] === dictValue('widget.gearPack.loadmap.title'),
  'the footer button names the view it opens, matching the Pack Load Map title (button said "'
  + (loadMapButton ? loadMapButton[1] : 'no button') + '", title says "'
  + dictValue('widget.gearPack.loadmap.title') + '")');
let loadMapOpened = 0;
let loadMapRefreshes = 0;
const mapFooter = makeFooterNode(['Tent']);
context.renderGearPackEditFooter(mapFooter, {
  progress() { return { packed: 1, total: 2, pct: 50 }; },
  onLoadMap() { loadMapOpened++; },
  onConfirm() {},
  refresh() { loadMapRefreshes++; },
});
mapFooter.controls['[data-gw-load-map]'].fn({ stopPropagation() {} });
assert(loadMapOpened === 1 && loadMapRefreshes === 0,
  'the Load-Map button delegates to onLoadMap, which is read-only and never refreshes');

const emptyFooter = makeFooterNode([]);
let emptyConfirm = 0;
context.renderGearPackEditFooter(emptyFooter, {
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  confirmState() { return {}; },
  onConfirmEmpty() { emptyConfirm++; },
  onConfirm() { emptyConfirm += 10; },
});
emptyFooter.controls['[data-gw-confirm]'].fn({ stopPropagation() {} });
assert(emptyConfirm === 1,
  'Confirm with an empty checklist delegates the empty-state message and does not confirm');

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
  onSummary() {},
  onConfirm() { dwConfirmed++; },
  refresh() {},
});
const dwHtml = dwFooter.innerHTML;
assert(dwHtml.indexOf('gw-pp-track') === -1 && dwHtml.indexOf('gw-pp-col') === -1
  && dwHtml.indexOf('data-gw-pack-all') === -1 && dwHtml.indexOf('data-gw-unpack-all') === -1
  && dwHtml.indexOf('data-gw-summary') === -1,
  'the deadweight tab hides the progress card and all three bulk actions');
assert(dwHtml.indexOf('Packed (') === -1 && dwHtml.indexOf('20 of 68') === -1
  && dwHtml.indexOf('Confirm gear packed') === -1,
  'the deadweight tab states no pack fraction — the numbers it hid are the ones it no longer claims');
assert(/data-gw-confirm/.test(dwHtml) && /gw-confirm-btn dialed/.test(dwHtml) && />OK</.test(dwHtml),
  'the deadweight tab keeps the green confirm CTA, relabelled to a plain OK');
dwFooter.querySelector('[data-gw-confirm]').fn({ stopPropagation() {} });
assert(dwConfirmed === 1 && dwPacked === 0,
  'the OK is the same confirm control and never packs anything on the way');
// An empty pack still takes the empty-state branch, exactly as the full
// footer's confirm does — the tab changed the LABEL, not the action.
const dwEmptyFooter = makeFooterNode([]);
let dwEmpty = 0;
context.renderGearPackEditFooter(dwEmptyFooter, {
  mode: 'deadweight',
  progress() { return { packed: 0, total: 0, pct: 0 }; },
  confirmState() { return {} },
  onConfirmEmpty() { dwEmpty++; },
  onConfirm() { dwEmpty += 10; },
});
dwEmptyFooter.querySelector('[data-gw-confirm]').fn({ stopPropagation() {} });
assert(dwEmpty === 1,
  'the deadweight OK still delegates the empty-state message instead of confirming');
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
assert(deadweightMain.innerHTML.indexOf('Dead weight: 450 g') !== -1
  && deadweightMain.innerHTML.indexOf('1 item unused') !== -1
  && deadweightMain.innerHTML.indexOf('Puffy &lt;Jacket&gt;') !== -1,
  'renders escaped Dead Weight rows, total, and count in the modal module');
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
  catOrder(cat) { return cat === 'Shelter' ? 0 : cat === 'Clothing' ? 1 : 99; },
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

const failedController = context.createGearPackEditModalController({});
const failedSlot = { id: 'card' };
const oldDocument = context.document;
context.document = { body: null, createElement() { return makeNode('div', false); } };
assert(failedController.open({ slot: failedSlot }) === false && failedController.isOpen() === false,
  'rolls back the session when the host cannot be mounted');
context.document = oldDocument;

console.log(`GearPackEditModal.tests.js: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;

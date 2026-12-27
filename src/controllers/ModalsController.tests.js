'use strict';

/**
 * src/controllers/ModalsController.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * PR-R4.2 — dialog lifecycle tests for globalShowConfirmDialogV2
 * (src/controllers/ModalsController.html).
 *
 * The dialog is embedded in a large classic <script> block, so the test
 * extracts the real function source and executes it in a VM sandbox with
 * a hand-rolled DOM mock (same pattern as retired-dashboard-widgets.tests.js
 * and shared-modal core tests — jsdom-free).
 *
 * Covered contracts:
 *   - Focus: opening the dialog moves focus to the cancel button (rAF).
 *   - Escape: closes from both the document and the overlay; no onConfirm.
 *   - Cancellation: cancel button, backdrop click, and the returned close()
 *     handle all dismiss without firing onConfirm.
 *   - Confirm: confirm button + returned confirm() handle fire onConfirm
 *     exactly once (double-fire guarded); string callbacks resolve via
 *     window[name].
 *   - Singleton: reopening replaces the previous dialog in the doc scope.
 *   - Restore: focus is returned to the previously-focused element on
 *     close; the document keydown listener is removed (no dangling handler).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
// Normalized to LF: the extraction regexes below are written with `\n`, so a
// CRLF working tree made this suite abort on its FIRST assertion while the
// contracts it pins were fine (same normalization as panel-content.tests.js).
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8').replace(/\r\n/g, '\n');

function assert(cond, label) {
  if (!cond) throw new Error('ModalsController.tests.js: ' + label);
}

// ── Minimal DOM mock ──────────────────────────────────────────────
function findById(el, id) {
  if (el.id === id) return el;
  for (const child of el.children) {
    const hit = findById(child, id);
    if (hit) return hit;
  }
  return null;
}

function makeEl(tag, doc) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    children: [],
    parentNode: null,
    _doc: doc,
    tabIndex: 0,
    style: { _props: {}, setProperty(k, v) { this._props[k] = String(v); }, borderColor: '' },
    classList: {
      add(c) { el.className = (el.className.split(/\s+/).filter(Boolean).concat([c])).join(' '); },
      remove(c) { el.className = el.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains(c) { return el.className.split(/\s+/).indexOf(c) >= 0; },
    },
    _attrs: {},
    _listeners: {},
    setAttribute(name, value) { el._attrs[name] = String(value); },
    getAttribute(name) { return (name in el._attrs) ? el._attrs[name] : null; },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
    remove() { if (el.parentNode) el.parentNode.removeChild(el); },
    addEventListener(type, fn) { (el._listeners[type] = el._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const a = el._listeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    dispatch(type, ev) { (el._listeners[type] || []).slice().forEach((fn) => fn(ev || {})); },
    focus() { if (el._doc) el._doc.activeElement = el; },
    querySelector(sel) {
      const m = /^#([\w-]+)$/.exec(sel);
      return m ? findById(el, m[1]) : null;
    },
  };
  // innerHTML setter: store the raw string and materialize id-bearing
  // children so querySelector('#id') resolves (no HTML parser in Node).
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() { return el._innerHTML || ''; },
    set(html) {
      el._innerHTML = String(html);
      el.children = el.children.filter((c) => !c._fromHtml);
      const re = /<\s*([a-z0-9-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g;
      let m;
      while ((m = re.exec(el._innerHTML)) !== null) {
        const child = makeEl(m[1], el._doc);
        child.id = m[2];
        child._fromHtml = true;
        // Capture button label text for assertions.
        const btnRe = new RegExp('<\\s*' + m[1] + '\\b[^>]*id="' + m[2] + '"[^>]*>([\\s\\S]*?)</' + m[1] + '>');
        const bm = btnRe.exec(el._innerHTML);
        if (bm) child._label = bm[1];
        child.parentNode = el;
        el.children.push(child);
      }
    },
  });
  return el;
}

function makeDoc() {
  const body = makeEl('body', null);
  const doc = {
    body,
    activeElement: null,
    _listeners: {},
    getElementById(id) { return findById(body, id) || null; },
    createElement(tag) { return makeEl(tag, doc); },
    addEventListener(type, fn) { (doc._listeners[type] = doc._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const a = doc._listeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    dispatch(type, ev) { (doc._listeners[type] || []).slice().forEach((fn) => fn(ev || {})); },
  };
  body._doc = doc;
  return doc;
}

// ── Extract the real dialog source and run it in a sandbox ────────
const controllerSource = read('src/controllers/ModalsController.html');
const fnMatch = controllerSource.match(/function globalShowConfirmDialogV2[\s\S]*?\n    \}\n(?=    window\.globalShowConfirmDialogV2)/);
assert(!!fnMatch, 'could not extract globalShowConfirmDialogV2 source');
const dialogExecutable = fnMatch[0] + '\nwindow.globalShowConfirmDialogV2 = globalShowConfirmDialogV2;';

function makeHarness() {
  const doc = makeDoc();
  const rafQueue = [];
  const win = {};
  const sandbox = {
    window: win,
    document: doc,
    requestAnimationFrame: (fn) => { rafQueue.push(fn); },
    console,
  };
  sandbox.ensureGconfirmStyles = () => {};
  vm.createContext(sandbox);
  vm.runInContext(dialogExecutable, sandbox);
  const flushRaf = () => { const q = rafQueue.slice(); rafQueue.length = 0; q.forEach((fn) => fn()); };
  return { doc, win, flushRaf };
}

function keyEvent(key, extra) {
  return Object.assign({ key, keyCode: key === 'Enter' ? 13 : 27, preventDefault() {}, target: null }, extra || {});
}
function clickEvent(target) {
  return { target, preventDefault() {} };
}

// ── 1. Open + focus behavior ──────────────────────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  const trigger = makeEl('button', doc);
  doc.activeElement = trigger;
  const handle = win.globalShowConfirmDialogV2({
    title: 'Delete?', message: 'Really?',
    confirmLabel: 'Delete', cancelLabel: 'Cancel',
  });

  assert(handle && typeof handle.close === 'function' && typeof handle.confirm === 'function',
    'returns { close, confirm } programmatic handle');
  assert(doc.getElementById('gconfirm-overlay') !== null, 'overlay appended to doc.body');
  const overlay = doc.getElementById('gconfirm-overlay');
  assert(overlay.getAttribute('role') === 'presentation', 'overlay role set');

  // Focus moves into the dialog (cancel button) after the open rAF.
  flushRaf();
  const cancelBtn = overlay.querySelector('#gconfirm-cancel-btn');
  const confirmBtn = overlay.querySelector('#gconfirm-confirm-btn');
  assert(cancelBtn !== null && confirmBtn !== null, 'buttons materialized from innerHTML');
  assert(cancelBtn._label === 'Cancel', 'cancel button renders its label');
  assert(confirmBtn._label === 'Delete', 'confirm button renders its label');
  assert(doc.activeElement === cancelBtn, 'open focuses the cancel button');
  assert(overlay.classList.contains('open'), 'overlay reaches open state after rAF');
}

// ── 1a. A dialog that carries a LIST may take the space it can get; a
//      one-line prompt stays compact ─────────────────────────────────
// User request: the hazard review (a gear row plus every HIGH/MED advisory
// with its mitigation) was sized like "Delete this item?" — 560px wide with a
// 130px list window, so four hazards meant one hazard and a scrollbar nobody
// was looking for.
//
// The rule is CONTENT, not viewport, because a wide box around two words
// reads as broken. `--rich` is set from the SAME `itemsHtml` that decides
// whether the list renders, so the two can never disagree.
{
  const rich = makeHarness();
  rich.win.globalShowConfirmDialogV2({
    title: 'Review serious hazards',
    message: 'These conditions may affect your route.',
    confirmLabel: 'Acknowledge & Review Gear',
    cancelLabel: 'Cancel',
    items: [
      { emoji: '🎒', title: 'Gear pack not confirmed', sub: 'No gear packed yet' },
      { emoji: '🌧️', severity: 'high', title: 'High rain probability 100%', sub: 'Waterproof layers essential.' },
      { emoji: '🌊', severity: 'med', title: 'Flash flood risk', sub: 'Avoid dry riverbeds.' },
    ],
  });
  const richCard = rich.doc.getElementById('gconfirm-overlay').children[0];
  assert(richCard.className.indexOf('gconfirm-card--rich') !== -1,
    'a dialog with an items list gets the --rich modifier (got className "' + richCard.className + '")');
  assert(richCard.innerHTML.indexOf('gconfirm-items') !== -1,
    '…and it really rendered the list, so the modifier and the content agree');

  const compact = makeHarness();
  compact.win.globalShowConfirmDialogV2({
    title: 'Delete?', message: 'Really?', confirmLabel: 'Delete', cancelLabel: 'Cancel',
  });
  const compactCard = compact.doc.getElementById('gconfirm-overlay').children[0];
  assert(compactCard.className === 'gconfirm-card',
    'a prompt with no items stays exactly as it was (got "' + compactCard.className + '")');
  assert(compactCard.innerHTML.indexOf('gconfirm-items') === -1,
    '…and renders no list at all');

  // The CSS that makes the difference, pinned at the source. Both bounds are
  // viewport-relative so a short window shrinks the dialog instead of letting
  // the actions row fall off the bottom, and only the LIST may give space
  // back — the title, message and actions stay put however many rows arrive.
  const cssBlock = controllerSource.slice(
    controllerSource.indexOf('const GCONFIRM_CSS = ['),
    controllerSource.indexOf('].join("\\n");', controllerSource.indexOf('const GCONFIRM_CSS = ['))
  );
  assert(/\.gconfirm-card \{[\s\S]*?max-width: 560px;/.test(cssBlock),
    'the base card keeps its 560px cap (every other confirm in the app is unchanged)');
  assert(/\.gconfirm-card--rich \{[\s\S]*?max-width: 820px;/.test(cssBlock),
    'a list-bearing dialog may use 820px');
  assert(/max-height: calc\(100dvh - 32px\)/.test(cssBlock),
    'and is clamped to the viewport so the actions can never fall off the bottom');
  assert(/max-height: calc\(100vh - 32px\)/.test(cssBlock),
    '…with a vh fallback for engines without dvh');
  assert(/\.gconfirm-card--rich \.gconfirm-items \{[\s\S]*?max-height: min\(46dvh, 420px\);/.test(cssBlock),
    'the LIST is the part that grows with the room available, capped at 420px');
  assert(/\.gconfirm-card--rich \.gconfirm-items \{[\s\S]*?min-height: 0;/.test(cssBlock),
    'min-height:0 so the list can actually shrink inside the clamped flex card');
  assert(/\.gconfirm-card--rich \.gconfirm-actions \{ margin-top: 0;/.test(cssBlock),
    'flex columns do not collapse margins — the collapsed gap is restated, not doubled');
  // The extra button's two tones. The default MUST stay destructive (every
  // existing three-way caller — MapPanel's "Discard & import" — relies on it),
  // and the opt-in positive tone must exist so a CONSTRUCTIVE third path is
  // never advertised in danger red.
  assert(/\.gconfirm-extra \{[\s\S]*?rgba\(239, 68, 68, 0\.12\)/.test(cssBlock),
    'the default extra tone is unchanged (destructive red)');
  assert(/\.gconfirm-extra--positive \{/.test(cssBlock),
    'the positive extra tone has its own rule');
  assert(/\.gconfirm-extra--positive \{[\s\S]*?rgba\(16, 185, 129/.test(cssBlock),
    '…painted in the success palette, not the danger one');
  // Three actions only share one row while every label fits on a single line.
  // The longest label in use ("Confirm Pack & Continue") is 201px at 13px/800,
  // so it needs ~231px per button — below ~797px of viewport the row wraps to
  // 2–3 stacked lines. Narrow widths stack the buttons instead, and the stack
  // is :has()-scoped so the two-button dialogs keep their existing row.
  const STACK_MQ = "'@media (max-width: 760px) {'";
  const mqAt = cssBlock.indexOf(STACK_MQ);
  assert(mqAt !== -1, 'three-action rows have a narrow-width media query');
  const stackMq = cssBlock.slice(mqAt, cssBlock.indexOf("'}'", mqAt) + 3);
  assert(/'  \.gconfirm-actions:has\(> \.gconfirm-extra\) \{ flex-direction: column; \}',/.test(stackMq),
    '…that stacks a row which actually has the extra button');
  assert(/'  \.gconfirm-actions:has\(> \.gconfirm-extra\) > button \{ width: 100%; flex: 0 0 auto; \}',/.test(stackMq),
    '…as full-width buttons, so no label has to wrap to three lines');
  assert(!/'  \.gconfirm-actions \{/.test(stackMq),
    '…and never restacks a two-button dialog (every existing confirm is unchanged)');
}

// ── 1b. messageHtml — opt-in rich message renders unescaped; plain
//      message stays escaped (output-boundary contract) ────────────
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Remove?',
    message: 'This deletes the item from your Gear Closet — gone.',
    messageHtml: 'This deletes the item from your <strong>Gear Closet</strong> — gone.',
  });
  flushRaf();
  const msg = findById(doc.getElementById('gconfirm-overlay'), 'gconfirm-msg');
  // The mock stores the full markup on the card (parent); the id-bearing
  // leaf is materialized without its own _innerHTML.
  const cardHtml = msg && msg.parentNode ? msg.parentNode._innerHTML : '';
  assert(cardHtml.indexOf('<strong>Gear Closet</strong>') !== -1,
    'messageHtml renders the highlighted markup verbatim (opt-in rich message)');
}
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({ title: 'T', message: 'plain <b>text</b>' });
  flushRaf();
  const msg = findById(doc.getElementById('gconfirm-overlay'), 'gconfirm-msg');
  const cardHtml = msg && msg.parentNode ? msg.parentNode._innerHTML : '';
  assert(cardHtml.indexOf('<b>text</b>') === -1 && cardHtml.indexOf('&lt;b&gt;text&lt;/b&gt;') !== -1,
    'plain message stays escaped (markup shown literally, not executed)');
}

// ── 1c. The two aliases the gear dialogs write ────────────────────
// `body` and `danger: true` are the shape three gear confirmations use, and the
// dialog read neither: the prompt appeared with its question and NOTHING under
// it, in the informational blue rather than the danger tone. `message`/`type`
// still win when both are given.
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Replace your gear checklist?',
    body: 'Autofill replaces your gear checklist with the Normal recommendations list.',
    confirmLabel: 'Replace my pack',
    cancelLabel: 'Keep my pack',
    danger: true,
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const msg = findById(overlay, 'gconfirm-msg');
  const cardHtml = msg && msg.parentNode ? msg.parentNode._innerHTML : '';
  assert(cardHtml.indexOf('Autofill replaces your gear checklist') !== -1,
    'a `body` renders as the dialog message (got the prompt with no explanation)');
  // The theme lands on the card as `--gconfirm-type` (the mock records
  // setProperty), so the tone is asserted where the renderer puts it.
  const card = findById(overlay, 'gconfirm-title');
  const cardEl = card ? card.parentNode : null;
  assert(cardEl && cardEl.style._props['--gconfirm-type'] === '#ef4444',
    'and `danger: true` paints the destructive theme instead of the primary one (got '
      + (cardEl ? cardEl.style._props['--gconfirm-type'] : 'no card') + ')');
}
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Both',
    message: 'MESSAGE WINS',
    body: 'BODY LOSES',
    type: 'warning',
    danger: true,
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const msg = findById(overlay, 'gconfirm-msg');
  const cardHtml = msg && msg.parentNode ? msg.parentNode._innerHTML : '';
  assert(cardHtml.indexOf('MESSAGE WINS') !== -1 && cardHtml.indexOf('BODY LOSES') === -1,
    '`message` wins over `body` when a caller passes both');
  const card2 = findById(overlay, 'gconfirm-title');
  const cardEl2 = card2 ? card2.parentNode : null;
  assert(cardEl2 && cardEl2.style._props['--gconfirm-type'] === '#f59e0b',
    'and an explicit `type` wins over `danger` (warning keeps its own theme, got '
      + (cardEl2 ? cardEl2.style._props['--gconfirm-type'] : 'no card') + ')');
}

// ── 2. Singleton replacement ──────────────────────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({ title: 'First', message: 'one' });
  win.globalShowConfirmDialogV2({ title: 'Second', message: 'two' });
  flushRaf();
  const overlays = doc.body.children.filter((c) => c.id === 'gconfirm-overlay');
  assert(overlays.length === 1, 'reopening replaces the prior dialog (singleton)');
}

// ── 3. Escape closes without firing onConfirm ─────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  let confirmed = 0;
  win.globalShowConfirmDialogV2({ title: 'T', message: 'M', onConfirm: () => { confirmed++; } });
  flushRaf();

  doc.dispatch('keydown', keyEvent('Escape'));
  assert(doc.getElementById('gconfirm-overlay') === null, 'Escape on document closes the dialog');
  assert(confirmed === 0, 'Escape does not fire onConfirm');

  // Overlay-level Escape also closes.
  win.globalShowConfirmDialogV2({ title: 'T2', message: 'M2', onConfirm: () => { confirmed++; } });
  flushRaf();
  const overlay2 = doc.getElementById('gconfirm-overlay');
  overlay2.dispatch('keydown', keyEvent('Escape'));
  assert(doc.getElementById('gconfirm-overlay') === null, 'Escape on overlay closes the dialog');
  assert(confirmed === 0, 'overlay Escape does not fire onConfirm');
}

// ── 4. Cancellation paths ─────────────────────────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  let confirmed = 0;
  win.globalShowConfirmDialogV2({ title: 'T', message: 'M', onConfirm: () => { confirmed++; } });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');

  // Cancel button click.
  const cancelBtn = overlay.querySelector('#gconfirm-cancel-btn');
  cancelBtn.dispatch('click', clickEvent(cancelBtn));
  assert(doc.getElementById('gconfirm-overlay') === null, 'cancel button closes the dialog');
  assert(confirmed === 0, 'cancel does not fire onConfirm');

  // Backdrop click (target === overlay).
  win.globalShowConfirmDialogV2({ title: 'T2', message: 'M2', onConfirm: () => { confirmed++; } });
  flushRaf();
  const overlay2 = doc.getElementById('gconfirm-overlay');
  overlay2.dispatch('click', clickEvent(overlay2));
  assert(doc.getElementById('gconfirm-overlay') === null, 'backdrop click closes the dialog');
  assert(confirmed === 0, 'backdrop click does not fire onConfirm');

  // Programmatic close() handle.
  const handle = win.globalShowConfirmDialogV2({ title: 'T3', message: 'M3', onConfirm: () => { confirmed++; } });
  handle.close();
  assert(doc.getElementById('gconfirm-overlay') === null, 'close() handle dismisses the dialog');
  assert(confirmed === 0, 'close() does not fire onConfirm');
  handle.close(); // idempotent — must not throw
}

// ── 5. Confirm paths ──────────────────────────────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  let confirmed = 0;
  win.globalShowConfirmDialogV2({ title: 'T', message: 'M', onConfirm: () => { confirmed++; } });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');

  const confirmBtn = overlay.querySelector('#gconfirm-confirm-btn');
  confirmBtn.dispatch('click', clickEvent(confirmBtn));
  assert(doc.getElementById('gconfirm-overlay') === null, 'confirm button closes the dialog');
  assert(confirmed === 1, 'confirm fires onConfirm once');

  // Double-fire guard: a second click after close is a no-op.
  confirmBtn.dispatch('click', clickEvent(confirmBtn));
  assert(confirmed === 1, 'repeated confirm clicks do not re-fire onConfirm');

  // Programmatic confirm() handle.
  const handle = win.globalShowConfirmDialogV2({ title: 'T2', message: 'M2', onConfirm: () => { confirmed++; } });
  handle.confirm();
  assert(confirmed === 2, 'confirm() handle fires onConfirm');

  // String callback resolves via window[name] (legacy v1 contract).
  let stringFired = 0;
  win.globalNamedConfirm = () => { stringFired++; };
  win.globalShowConfirmDialogV2({ title: 'T3', message: 'M3', onConfirm: 'globalNamedConfirm' });
  flushRaf();
  const overlay3 = doc.getElementById('gconfirm-overlay');
  overlay3.querySelector('#gconfirm-confirm-btn').dispatch('click', clickEvent(overlay3.querySelector('#gconfirm-confirm-btn')));
  assert(stringFired === 1, 'string onConfirm resolves window[name] and fires');
}

// ── 5b. Optional third button (extraLabel/onExtra) ─────────────────
// Three-way dialogs (e.g. import: Save current / Discard current / Cancel)
// render an extra button between Cancel and Confirm that fires onExtra.
{
  const { doc, win, flushRaf } = makeHarness();
  let confirmed = 0, extraFired = 0;
  win.globalShowConfirmDialogV2({
    title: 'Import?', message: 'Replaces current',
    confirmLabel: 'Save & import',
    extraLabel: 'Discard & import',
    cancelLabel: 'Cancel',
    onConfirm: () => { confirmed++; },
    onExtra: () => { extraFired++; },
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const extraBtn = overlay.querySelector('#gconfirm-extra-btn');
  assert(extraBtn !== null, 'extra button materializes when extraLabel is set');
  // The mock stores raw innerHTML (no entity decoding) — the real DOM shows
  // "Discard & import" once &amp; renders.
  assert(extraBtn._label === 'Discard &amp; import', 'extra button renders its label');
  assert(confirmed === 0 && extraFired === 0, 'open fires neither callback');

  // Clicking the extra button fires onExtra (NOT onConfirm) and closes.
  extraBtn.dispatch('click', clickEvent(extraBtn));
  assert(extraFired === 1, 'extra click fires onExtra once');
  assert(confirmed === 0, 'extra click does not fire onConfirm');
  assert(doc.getElementById('gconfirm-overlay') === null, 'extra click closes the dialog');

  // Double-fire guard on extra.
  extraBtn.dispatch('click', clickEvent(extraBtn));
  assert(extraFired === 1, 'repeated extra clicks do not re-fire onExtra');

  // Programmatic extra() handle.
  const handle = win.globalShowConfirmDialogV2({
    title: 'T2', message: 'M2',
    extraLabel: 'Discard', onExtra: () => { extraFired++; },
  });
  assert(typeof handle.extra === 'function', 'handle exposes extra()');
  handle.extra();
  assert(extraFired === 2, 'extra() handle fires onExtra');

  // Enter on the extra button fires onExtra (keyboard parity).
  win.globalShowConfirmDialogV2({
    title: 'T3', message: 'M3',
    extraLabel: 'Discard', onExtra: () => { extraFired++; },
  });
  flushRaf();
  const extra3 = doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-extra-btn');
  doc.activeElement = extra3;
  doc.dispatch('keydown', keyEvent('Enter', { target: extra3 }));
  assert(extraFired === 3, 'Enter on the extra button fires onExtra');
}

// ── 5b-2. Extra button TONE (positive vs the default destructive) ──
// A constructive third path ("Confirm Pack & Continue") must not be painted in
// the danger colour, which is what the default extra button uses.
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Positive', message: 'M',
    confirmLabel: 'Start anyway', cancelLabel: 'Cancel',
    extraLabel: 'Confirm Pack & Continue', extraTone: 'positive',
  });
  flushRaf();
  // The class is read from the MARKUP: the button is built inside the card's
  // innerHTML string, so the DOM mock only carries it there (a parsed button
  // exposes `_label`, not a className — see 5b).
  const posCard = doc.getElementById('gconfirm-overlay').children[0];
  const posTag = /<button[^>]*id="gconfirm-extra-btn"[^>]*>/.exec(posCard.innerHTML);
  assert(posTag !== null, 'extra button still materializes when extraTone is set');
  assert(posTag[0].indexOf('gconfirm-extra--positive') !== -1,
    'extraTone:positive adds the positive class (got "' + posTag[0] + '")');
  assert(/class="[^"]*\bgconfirm-extra\b/.test(posTag[0]),
    '…and keeps the base class, so behaviour/layout are unchanged');

  // Default: omitting the tone keeps the destructive button untouched.
  const { doc: doc2, win: win2, flushRaf: flush2 } = makeHarness();
  win2.globalShowConfirmDialogV2({
    title: 'Default', message: 'M', extraLabel: 'Discard & import', cancelLabel: 'Cancel',
  });
  flush2();
  const defCard = doc2.getElementById('gconfirm-overlay').children[0];
  const defTag = /<button[^>]*id="gconfirm-extra-btn"[^>]*>/.exec(defCard.innerHTML);
  assert(defTag !== null, 'the default extra button still renders');
  assert(defTag[0].indexOf('gconfirm-extra--positive') === -1,
    'omitting extraTone keeps the default (destructive) extra button');
  assert(/class="gconfirm-extra"/.test(defTag[0]),
    'and renders the bare class (no stray modifier) — existing callers unchanged');
}


// ── 5b-3. Action ORDER — extra before Confirm by default, opt-out ──
// The row has always read [extra][Confirm]. A caller whose Confirm is the plain
// decision may ask for the opposite order so the row reads the way the choice
// reads (user request: "place the start anyway first and then confirm pack &
// continue").
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Start with an unconfirmed gear pack?', message: 'M', closeOnly: true,
    confirmLabel: 'Start anyway',
    extraLabel: 'Confirm Pack & Continue', extraTone: 'positive',
    extraAfterConfirm: true,
  });
  flushRaf();
  const card = doc.getElementById('gconfirm-overlay').children[0];
  const confirmAt = card.innerHTML.indexOf('id="gconfirm-confirm-btn"');
  const extraAt = card.innerHTML.indexOf('id="gconfirm-extra-btn"');
  assert(confirmAt !== -1 && extraAt !== -1, 'both actions still render');
  assert(confirmAt < extraAt,
    'extraAfterConfirm places the extra AFTER Confirm (Start anyway leads the row)');
  assert((card.innerHTML.match(/id="gconfirm-extra-btn"/g) || []).length === 1,
    '…and the extra is still drawn exactly once');

  // Default unchanged: existing three-way dialogs keep the extra on the left.
  const { doc: doc2, win: win2, flushRaf: flush2 } = makeHarness();
  win2.globalShowConfirmDialogV2({
    title: 'Import?', message: 'M', confirmLabel: 'Save & import',
    extraLabel: 'Discard & import', cancelLabel: 'Cancel',
  });
  flush2();
  const card2 = doc2.getElementById('gconfirm-overlay').children[0];
  const confirmAt2 = card2.innerHTML.indexOf('id="gconfirm-confirm-btn"');
  const extraAt2 = card2.innerHTML.indexOf('id="gconfirm-extra-btn"');
  assert(extraAt2 !== -1 && extraAt2 < confirmAt2,
    'omitting the flag keeps the extra before Confirm — existing callers unchanged');
}

// ── 5c. No extra button when extraLabel is omitted (backward compat) ─
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({ title: 'T', message: 'M', confirmLabel: 'Ok', cancelLabel: 'Cancel' });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  assert(overlay.querySelector('#gconfirm-extra-btn') === null,
    'no extra button rendered when extraLabel is omitted');
  // The card's direct buttons are the ✕ (its own corner control) and the
  // actions row, whose buttons are cancel + confirm only (no extra).
  const card = overlay.children[0];
  const buttons = card.children.filter((c) => /^BUTTON$/.test(c.tagName));
  assert(buttons.length === 3,
    'legacy two-action row preserved (cancel + confirm) beside the ✕ close');
  const closeTag = /<button[^>]*id="gconfirm-close-btn"[^>]*>/.exec(card.innerHTML);
  assert(!!overlay.querySelector('#gconfirm-close-btn') && closeTag !== null,
    'the card carries its own ✕ close button');
  assert(!!closeTag && /aria-label="Close"/.test(closeTag[0]),
    'and it names itself for a screen reader (got ' + (closeTag ? closeTag[0] : 'none') + ')');
  assert((card.innerHTML.match(/<button[^>]*id="gconfirm-[a-z]+-btn"/g) || []).length === 3,
    'and the markup holds exactly three buttons: ✕, cancel, confirm');
}

// ── 5d. closeOnly + confirmTone: the hazard dialog's own chrome ──
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Review hazards', message: 'M', closeOnly: true,
    confirmLabel: 'Start trip anyway', confirmTone: 'positive',
    extraLabel: 'Acknowledge & Review Meals', extraTone: 'neutral',
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const card = overlay.children[0];
  assert(overlay.querySelector('#gconfirm-cancel-btn') === null,
    'closeOnly drops the Cancel button — the ✕ is the one dismissal');
  assert(!!overlay.querySelector('#gconfirm-close-btn'), 'while the ✕ is always there');
  const confirmTag = /<button[^>]*id="gconfirm-confirm-btn"[^>]*>/.exec(card.innerHTML);
  assert(!!confirmTag && confirmTag[0].indexOf('gconfirm-confirm--positive') !== -1,
    'confirmTone: positive paints the primary action in the success ramp');
  const extraTag = /<button[^>]*id="gconfirm-extra-btn"[^>]*>/.exec(card.innerHTML);
  assert(!!extraTag && extraTag[0].indexOf('gconfirm-extra--neutral') !== -1,
    'extraTone: neutral keeps the secondary action out of the danger colour');
}

// ── 5e. The ✕ dismisses without firing any action ──
{
  const { doc, win, flushRaf } = makeHarness();
  let fired = 0;
  win.globalShowConfirmDialogV2({
    title: 'T', message: 'M', closeOnly: true, confirmLabel: 'Go',
    onConfirm: function () { fired++; },
  });
  flushRaf();
  doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-close-btn').dispatch('click');
  assert(fired === 0, 'the ✕ closes without running the primary action');
  assert(doc.getElementById('gconfirm-overlay') === null, 'and removes the overlay');
}

// ── 6. Focus restore + listener cleanup ───────────────────────────
{
  const { doc, win, flushRaf } = makeHarness();
  const trigger = makeEl('button', doc);
  doc.activeElement = trigger;

  // Escape close restores focus to the trigger.
  win.globalShowConfirmDialogV2({ title: 'T', message: 'M' });
  flushRaf();
  assert(doc.activeElement !== trigger, 'dialog has focus while open');
  doc.dispatch('keydown', keyEvent('Escape'));
  assert(doc.activeElement === trigger, 'Escape close restores focus to the previously-focused element');

  // Cancel close restores focus too.
  win.globalShowConfirmDialogV2({ title: 'T2', message: 'M2' });
  flushRaf();
  doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-cancel-btn')
    .dispatch('click', clickEvent(doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-cancel-btn')));
  assert(doc.activeElement === trigger, 'cancel close restores focus to the previously-focused element');

  // Confirm close restores focus.
  win.globalShowConfirmDialogV2({ title: 'T3', message: 'M3' });
  flushRaf();
  doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-confirm-btn')
    .dispatch('click', clickEvent(doc.getElementById('gconfirm-overlay').querySelector('#gconfirm-confirm-btn')));
  assert(doc.activeElement === trigger, 'confirm close restores focus to the previously-focused element');

  // Listener cleanup: after close, a stray Escape on the document is a no-op.
  const docKeydownCount = (doc._listeners.keydown || []).length;
  doc.dispatch('keydown', keyEvent('Escape'));
  assert(doc.getElementById('gconfirm-overlay') === null, 'post-close Escape leaves nothing mounted');
  assert(docKeydownCount === 0, 'document keydown listener removed on close');
}

// ── 7. FragmentLoader.remount bypasses the _mounted guard ─────────
// Regression for the "modalEl is null" unhandled rejection: a panel
// teardown can destroy the already-mounted #map-view-modal. The map opener
// self-heals via FragmentLoader.remount — which MUST re-mount even though
// mount()'s _mounted guard would skip. Extract the real FragmentLoader
// source (window.FragmentLoader = { ... }; closing at the `preload` method)
// and drive it with a stubbed fetch + DOM.
{
  // Anchor to the `preload` method (the literal's last member) instead of
  // stopping at the first 2-space-indented `};` — a future inner line at
  // that indent would otherwise silently truncate the extracted object.
  const loaderSource = controllerSource.match(/window\.FragmentLoader = \{[\s\S]*?\n    preload\(fragmentId\) \{[\s\S]*?\n  \};/);
  assert(!!loaderSource, 'could not extract FragmentLoader source');

  const doc = makeDoc();
  const mountNode = makeEl('div', doc);
  mountNode.id = 'map-view-mount';
  doc.body.appendChild(mountNode);

  let mountImplCalls = 0;
  const win = {};
  const sandbox = {
    window: win,
    document: doc,
    fetch: async () => ({ ok: true, text: async () => '<div id="map-view-modal" class="hidden"><div class="map-panel"></div></div>' }),
    DOMParser: function () {
      return { parseFromString: () => ({ querySelectorAll: () => [] }) };
    },
    console,
    setTimeout: (fn) => 0,
    clearTimeout: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext('window.FragmentLoader = ' + loaderSource[0].replace(/^window\.FragmentLoader = /, ''), sandbox);
  const FL = win.FragmentLoader;
  // Stub the private impl so we can count re-mounts without a real DOM.
  // Mirror the real _mountImpl's `this._mounted.add(mountNodeId)` side
  // effect so the idempotent-mount guard behaves like production.
  FL._mountImpl = async (fragmentId, mountNodeId) => {
    mountImplCalls++;
    FL._mounted.add(mountNodeId);
  };

  (async () => {
    await FL.mount('map-view', 'map-view-mount');
    const afterFirstMount = mountImplCalls;
    await FL.mount('map-view', 'map-view-mount');
    assert(mountImplCalls === afterFirstMount, 'mount() is idempotent (second call skipped by _mounted guard)');

    // Destroy the modal, then remount — must re-run _mountImpl.
    FL._mounted.add('map-view-mount'); // already marked mounted
    await FL.remount('map-view', 'map-view-mount');
    assert(mountImplCalls === afterFirstMount + 1,
      'remount() re-executes _mountImpl even when _mounted already has the node');

    // Concurrent-call safety: overlapping remounts share one in-flight op.
    const p1 = FL.remount('map-view', 'map-view-mount');
    const p2 = FL.remount('map-view', 'map-view-mount');
    await Promise.all([p1, p2]);
    assert(mountImplCalls === afterFirstMount + 2,
      'concurrent remount() calls share a single in-flight op (no double mount)');

    console.log('ModalsController.tests.js: confirm-dialog lifecycle + FragmentLoader.remount contracts passed');
  })().catch((e) => { console.error(e); process.exit(1); });
}

// ── Offline identity snapshot (offline-app proposal §4.1) ───────────────
// Static contract checks on globalUpdateUserInfo: the snapshot is persisted
// on successful /api/auth/check (identity METADATA only), never carries
// sensitive fields, is read (not written) on failure to hydrate an
// `offline: true` identity, and clears via the namespaced reset on sign-out.
{
  const src = controllerSource;
  const successIx = src.indexOf("TripDialedStorage.set('td_identity_snapshot'");
  assert(successIx !== -1, 'persists td_identity_snapshot on successful auth check');
  if (successIx !== -1) {
    const snapChunk = src.slice(successIx, successIx + 600);
    assert(/id: user\.id/.test(snapChunk), 'snapshot carries the user id');
    assert(/email: user\.email/.test(snapChunk), 'snapshot carries email');
    assert(/displayName: _displayName/.test(snapChunk), 'snapshot carries displayName');
    assert(!/password|token|secret|apiKey|session/i.test(snapChunk),
      'snapshot is metadata only — no password/token/secret/apiKey/session fields');
  }
  // Offline outbox (offline-app proposal §4.1 cleanup): queued user
  // mutations must never survive logout — the sign-out path calls
  // OfflineOutbox.clear() alongside resetOwned() + AppCache.clear().
  const outboxClearIx = src.indexOf('window.OfflineOutbox.clear');
  assert(outboxClearIx !== -1, 'sign-out path wipes the offline outbox (OfflineOutbox.clear)');
  if (outboxClearIx !== -1) {
    const clearChunk = src.slice(outboxClearIx - 700, outboxClearIx + 120);
    assert(/AppCache\.clear/.test(clearChunk), 'outbox wipe sits with the other logout cache clearing');
    assert(/resetOwned/.test(clearChunk), 'outbox wipe sits alongside resetOwned()');
  }
  const failIx = src.indexOf("console.error('Failed to fetch user info:', err);");
  assert(failIx !== -1, 'auth-check failure path present (offline hydration hook)');
  if (failIx !== -1) {
    const failChunk = src.slice(failIx, failIx + 1500);
    assert(/TripDialedStorage\.get\('td_identity_snapshot'/.test(failChunk),
      'failure path READS the snapshot');
    assert(!/TripDialedStorage\.set/.test(failChunk),
      'failure path never writes the snapshot (only the success path refreshes it)');
    assert(/offline: true/.test(failChunk), 'hydrated identity is marked offline: true');
    assert(/!window\.__userIdentity/.test(failChunk),
      'hydration only applies when no live identity is set (never clobbers a real check)');
  }

  // ── The dashboard background OFFLINE (user report: "if no connection to the
  // server we do not load our normal bg") ─────────────────────────────────
  // The per-account visual theme (tint / backdrop / render mode / custom
  // canvas) is DEVICE-LOCAL, so nothing has to be fetched to paint it — but it
  // was applied only by the identity-resolved pass on the SUCCESS path. An
  // offline boot (auth check rejects → snapshot hydrates `__userIdentity`) is
  // not that path, so the dashboard came up on the neutral default until the
  // user opened the Theme panel. The snapshot IS the identity the theme keys are
  // scoped to, so the failure branch applies it too — through the SAME applier,
  // and guarded on an identity actually being present.
  const themeIx = src.indexOf('Per-account visual theme, OFFLINE');
  assert(themeIx !== -1, 'the offline branch applies the cached per-account theme');
  const offlineGuardIx = src.indexOf('if (window.__userIdentity && typeof window.globalApplyAccountTheme', themeIx);
  assert(offlineGuardIx !== -1,
    '...only with an identity (the theme keys are per-account; no leak into the default canvas)');
  if (offlineGuardIx !== -1) {
    const offlineCallIx = src.indexOf('window.globalApplyAccountTheme();', offlineGuardIx);
    assert(offlineCallIx !== -1 && offlineCallIx - offlineGuardIx < 200,
      '...through the one applier the online path uses, never a second copy');
    assert(/^window\.globalApplyAccountTheme\(\);/.test(src.slice(offlineCallIx, offlineCallIx + 60)),
      '...as a bare call (no inline key logic here — the applier owns the lookup)');
    // The catch line gained a second condition (`&& !databaseDown`), so the exact
    // literal stopped matching and this took the whole "offline theme" check with
    // it. The INTENT is "the theme call sits inside the auth-check failure
    // branch", which the tolerant pattern keeps measuring.
    const catchIx = (function () {
      const m = /if \(!\(err && err\.offline\)[^\n]*Failed to fetch user info/.exec(src);
      return m ? m.index : -1;
    })();
    assert(catchIx !== -1 && catchIx < offlineGuardIx && offlineGuardIx < src.indexOf('globalUpdateUserInfo =', catchIx),
      '...inside the auth-check failure branch (the path an offline boot actually takes)');
  }
  // The applier paints the backdrop LAYER through its single owner instead of
  // duplicating the element bookkeeping — html[data-backdrop] alone left the
  // saved pattern selected but invisible.
  const applyIx = src.indexOf('function globalApplyAccountTheme()');
  assert(applyIx !== -1, 'globalApplyAccountTheme is present');
  if (applyIx !== -1) {
    const applyEnd = src.indexOf('globalApplyAccountTheme =', applyIx);
    const applyBody = src.slice(applyIx, applyEnd === -1 ? applyIx + 4200 : applyEnd);
    assert(/window\.ColorTintPanel && typeof window\.ColorTintPanel\.syncBackdropLayer === 'function'/.test(applyBody),
      'the applier delegates the backdrop layer to its owner (ColorTintPanel)');
    assert(/ColorTintPanel\.syncBackdropLayer\(savedBackdrop\)/.test(applyBody),
      '...with the SAVED mode');
    assert(!/td-svg-backdrop-container/.test(src),
      'the layer element is never built in a second place (one owner)');
  }
  console.log('ModalsController.tests.js: offline identity snapshot contract passed');
}

// ── Create-trip discard gate (globalConfirmTripCreation) ───────────
// Single source of truth: ANY surface that replaces the current trip
// (Inspiration create-plan, Celestial Outlook Plan Trip, dashboard Plan
// New Trip, …) routes through this gate. No active trip → onProceed
// immediately; active trip → the gconfirm-card confirmation shows and the
// trip is discarded ONLY on confirm (canonical teardown via
// atClearActiveTripState).
{
  const gateMatch = controllerSource.match(/function globalConfirmTripCreation[\s\S]*?\n    \}\n(?=    window\.globalConfirmTripCreation)/);
  assert(!!gateMatch, 'could not extract globalConfirmTripCreation source');
  const gateExecutable = gateMatch[0] + '\nwindow.globalConfirmTripCreation = globalConfirmTripCreation;';

  function gateHarness(overrides) {
    overrides = overrides || {};
    const doc = makeDoc();
    const rafQueue = [];
    const win = {
      globalGetDesignerDraft: overrides.globalGetDesignerDraft || function () { return null; },
      atReadTripDraft: overrides.atReadTripDraft || function () { return null; },
      atClearActiveTripState: overrides.atClearActiveTripState || function () {},
      globalT: overrides.globalT || null,
      i18nDict: overrides.i18nDict || {},
      globalShowConfirmDialogV2: overrides.showDialog || function () {},
    };
    const sandbox = {
      window: win,
      document: doc,
      requestAnimationFrame: (fn) => { rafQueue.push(fn); },
      console,
      tdGetLocale: function () { return (overrides.locale) || 'en'; },
    };
    sandbox.ensureGconfirmStyles = () => {};
    vm.createContext(sandbox);
    // Run the real dialog first so the gate's show call is the REAL
    // implementation (gconfirm-card markup + button wiring).
    vm.runInContext(dialogExecutable, sandbox);
    vm.runInContext(gateExecutable, sandbox);
    const flushRaf = () => { const q = rafQueue.slice(); rafQueue.length = 0; q.forEach((fn) => fn()); };
    return { doc, win, sandbox, flushRaf };
  }

  // (a) No active trip → onProceed fires immediately, no dialog.
  {
    const { doc, win } = gateHarness({});
    let proceeded = 0;
    win.globalConfirmTripCreation(function () { proceeded++; });
    assert(proceeded === 1, 'no active trip: onProceed runs immediately');
    assert(doc.getElementById('gconfirm-overlay') === null, 'no active trip: no confirmation dialog');
  }

  // (b) Active trip → dialog shows; Cancel does NOT discard or proceed.
  {
    const { doc, win, flushRaf } = gateHarness({
      globalGetDesignerDraft: function () { return { origin: 'Sierra', activity: 'hike', startDate: '2026-09-20T08:00' }; },
    });
    let proceeded = 0;
    let discarded = 0;
    win.atClearActiveTripState = function () { discarded++; };
    win.globalConfirmTripCreation(function () { proceeded++; });
    assert(doc.getElementById('gconfirm-overlay') !== null, 'active trip: confirmation dialog shows');
    assert(proceeded === 0, 'active trip: onProceed NOT called before confirm');
    flushRaf();
    const cancelBtn = doc.getElementById('gconfirm-cancel-btn');
    cancelBtn.dispatch('click', clickEvent(cancelBtn));
    assert(discarded === 0, 'cancel does not discard the trip');
    assert(proceeded === 0, 'cancel does not proceed');
  }

  // (c) Active trip + Confirm → canonical teardown THEN onProceed.
  {
    const { doc, win, flushRaf } = gateHarness({
      globalGetDesignerDraft: function () { return { origin: 'Sierra', activity: 'hike', startDate: '2026-09-20T08:00' }; },
    });
    const calls = [];
    win.atClearActiveTripState = function () { calls.push('discard'); };
    win.globalConfirmTripCreation(function () { calls.push('proceed'); });
    flushRaf();
    const confirmBtn = doc.getElementById('gconfirm-confirm-btn');
    confirmBtn.dispatch('click', clickEvent(confirmBtn));
    assert(JSON.stringify(calls) === '["discard","proceed"]',
      'confirm discards (canonical teardown) BEFORE onProceed (got ' + JSON.stringify(calls) + ')');
  }

  // (d) Active trip: the dialog carries the translated discard copy.
  {
    const { doc, win, flushRaf } = gateHarness({
      globalGetDesignerDraft: function () { return { origin: 'Sierra', activity: 'hike', startDate: '2026-09-20T08:00' }; },
      i18nDict: {
        'dashboard.dialog.newTrip.title': { en: 'Start a new trip?', es: '¿Empezar un nuevo viaje?' },
        'dashboard.dialog.newTrip.continue': { en: 'Continue anyway', es: 'Continuar de todos modos' },
        'dashboard.dialog.newTrip.cancel': { en: 'Cancel', es: 'Cancelar' },
      },
      locale: 'es',
    });
    win.globalConfirmTripCreation(function () {});
    flushRaf();
    const overlay = doc.getElementById('gconfirm-overlay');
    const titleEl = overlay.querySelector('#gconfirm-title');
    const confirmBtn = overlay.querySelector('#gconfirm-confirm-btn');
    const cancelBtn = overlay.querySelector('#gconfirm-cancel-btn');
    assert(titleEl && titleEl._label === '¿Empezar un nuevo viaje?',
      'gate dialog title renders Spanish (got ' + (titleEl && titleEl._label) + ')');
    assert(confirmBtn._label === 'Continuar de todos modos' && cancelBtn._label === 'Cancelar',
      'gate dialog action labels render Spanish');
  }
  console.log('ModalsController.tests.js: create-trip discard gate (globalConfirmTripCreation) passed');
}

// ── Items with optional title/sub highlight the title (hazard dialog) ──
// The serious-hazards review passes each hazard as { title, sub } so the
// dialog renders the title as a bold heading and the detail as a muted
// caption; title-less items (legacy callers) stay a single flat row.
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Review serious hazards',
    message: 'Check these before starting.',
    items: [
      { title: 'Heatwave', sub: '39°C — midday exposure', emoji: '🚩' },
      { name: 'Plain note' }
    ],
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const cardHtml = overlay.children[0] ? overlay.children[0]._innerHTML : '';
  assert(cardHtml.indexOf('<span class="gconfirm-item-title">Heatwave</span>') !== -1,
    'hazard title renders in the highlighted title span');
  assert(cardHtml.indexOf('<span class="gconfirm-item-sub">39°C — midday exposure</span>') !== -1,
    'hazard detail renders as the muted sub caption');
  assert(cardHtml.indexOf('<div class="gconfirm-item">📦 Plain note</div>') !== -1,
    'title-less items keep the legacy flat row');
  console.log('ModalsController.tests.js: hazard items title/sub highlight contract passed');
}

// ── Hazard items carry the severity tier badge + per-hazard time chip ──
// The serious-hazards dialog passes { severity, time } so each row shows
// the HIGH/MED badge (accent) and the hazard's date/time as a compact chip
// — the highlighted-title contract from above stays intact (user request:
// readable hazard list with date+time per hazard).
{
  const { doc, win, flushRaf } = makeHarness();
  win.globalShowConfirmDialogV2({
    title: 'Review serious hazards',
    message: 'Check these before starting.',
    items: [
      { title: 'Heatwave', sub: 'Pack extra water', severity: 'high', time: 'Wed Sep 6 14:00', emoji: '🚩' },
      { title: 'Breezy', sub: 'Wind shell', severity: 'med', time: '', emoji: '🍃' },
    ],
  });
  flushRaf();
  const overlay = doc.getElementById('gconfirm-overlay');
  const cardHtml = overlay.children[0] ? overlay.children[0]._innerHTML : '';
  assert(cardHtml.indexOf('<span class="gconfirm-item-sev high">HIGH</span>') !== -1,
    'high hazard renders the HIGH tier badge');
  assert(cardHtml.indexOf('<span class="gconfirm-item-sev med">MED</span>') !== -1,
    'med hazard renders the MED tier badge');
  assert(cardHtml.indexOf('<span class="gconfirm-item-time">🕐 Wed Sep 6 14:00</span>') !== -1,
    'hazard with a known when renders the time chip');
  assert(cardHtml.indexOf('gconfirm-item-time') !== -1 && cardHtml.indexOf('🕐 Breezy') === -1,
    'hazard without a when omits the time chip');
  assert(cardHtml.indexOf('<span class="gconfirm-item-title">Heatwave</span>') !== -1,
    'tier badge + time chip keep the highlighted title');
  console.log('ModalsController.tests.js: hazard severity badge + time chip contract passed');
}

// ── Per-account theme blank slate ─────────────────────────────────────
// Theme/background preferences are browser-local and scoped by email. A
// deleted-then-recreated account has the SAME email but a NEW user id, so
// the applier compares a stored owner marker and wipes the old colours.
{
  const start = controllerSource.indexOf('function globalApplyAccountTheme()');
  const end = controllerSource.indexOf('window.globalApplyAccountTheme = globalApplyAccountTheme;', start);
  assert(start !== -1 && end !== -1, 'globalApplyAccountTheme source extractable');
  const fnSrc = controllerSource.slice(start, end);

  function runTheme({ user, store }) {
    const map = new Map(Object.entries(store || {}));
    const localStorage = {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
    };
    const attrs = {};
    const styleProps = {};
    const doc = {
      documentElement: {
        setAttribute: (k, v) => { attrs[k] = String(v); },
        removeAttribute: (k) => { delete attrs[k]; },
        style: {
          setProperty: (k, v) => { styleProps[k] = v; },
          removeProperty: (k) => { delete styleProps[k]; },
        },
      },
      getElementById: () => null,
      createElement: () => ({ setAttribute() {}, style: {} }),
      head: { appendChild() {} },
    };
    const safe = String(user.email || '').replace(/[^a-zA-Z0-9@._-]/g, '_');
    const win = {
      __userIdentity: user,
      getThemePrefKey: (k) => (user.email ? k + '_' + safe : k),
      ColorTintPanel: { syncBackdropLayer() {} },
      globalRenderTimeOfDayBackdrop() {},
    };
    const sandbox = { window: win, document: doc, localStorage, Date, String, parseInt, isNaN, Math };
    vm.createContext(sandbox);
    vm.runInContext(fnSrc + '\nglobalApplyAccountTheme();', sandbox);
    return { map, attrs, styleProps };
  }

  const email = 'same@example.com';
  const safe = 'same@example.com';
  const scoped = {
    ['pref_color_tint_' + safe]: 'midnight',
    ['pref_backdrop_mode_' + safe]: 'aurora',
    ['pref_render_mode_' + safe]: 'pixel',
    ['pref_backdrop_custom_color_' + safe]: '#101820',
    ['pref_theme_owner_' + safe]: 'old-user-id',
  };

  // Same email, NEW account id → old colours are wiped.
  const recreated = runTheme({ user: { id: 'new-user-id', email }, store: scoped });
  assert(!recreated.map.has('pref_color_tint_' + safe), 'recreated account: old tint wiped');
  assert(!recreated.map.has('pref_backdrop_mode_' + safe), 'recreated account: old backdrop wiped');
  assert(!recreated.map.has('pref_render_mode_' + safe), 'recreated account: old render mode wiped');
  assert(!recreated.map.has('pref_backdrop_custom_color_' + safe), 'recreated account: old custom colour wiped');
  assert(recreated.map.get('pref_theme_owner_' + safe) === 'new-user-id', 'owner marker stamped with new user id');
  assert(recreated.attrs['data-color-tint'] === undefined && recreated.attrs['data-backdrop'] === undefined,
    'recreated account paints the neutral default');
  assert(recreated.attrs['data-bg-tone'] === 'dark', 'recreated account gets the dark default tone');

  // Same email, SAME account id → saved theme is kept and applied.
  const same = runTheme({ user: { id: 'old-user-id', email }, store: scoped });
  assert(same.map.get('pref_color_tint_' + safe) === 'midnight', 'existing account: tint preserved');
  assert(same.attrs['data-color-tint'] === 'midnight', 'existing account: tint applied');
  assert(same.attrs['data-backdrop'] === 'aurora', 'existing account: backdrop applied');

  // Signed-in read removes legacy unscoped keys instead of leaking them.
  const legacy = runTheme({
    user: { id: 'u1', email: 'fresh@example.com' },
    store: { pref_color_tint: 'golden', pref_backdrop_mode: 'robot' },
  });
  assert(!legacy.map.has('pref_color_tint') && !legacy.map.has('pref_backdrop_mode'),
    'legacy unscoped theme keys are dropped once identity is known');
  assert(legacy.attrs['data-color-tint'] === undefined,
    'legacy bare keys never paint a newly signed-in account');
  console.log('ModalsController.tests.js: per-account theme blank-slate contract passed');
}

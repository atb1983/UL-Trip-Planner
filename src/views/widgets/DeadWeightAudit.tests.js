/**
 * DeadWeightAudit.tests.js — the ONE used/never-used verdict.
 *
 * Both audit lists (the pack flow's Dead Weight stage and the archived trip's
 * "Packed gear review") render this control. The cases below pin the two facts a
 * drifted copy used to get wrong: which state is `aria-pressed`, and whether a
 * read-only row is a tag rather than a button.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, 'DeadWeightAudit.mjs'), 'utf8')
  .replace(/^export\s+/gm, '');
const win = {};
vm.runInContext(src, vm.createContext({ window: win, console }));
const audit = win.DeadWeightAudit;

assert(audit && typeof audit.verdict === 'function',
  'the module publishes the verdict for the classic include (window.DeadWeightAudit)');

// ── The archive vocabulary: is-bad / is-ok, toggle when editable ────────────
// The surface's own vocabulary is PASSED IN (`is-bad` / `is-ok`), exactly as
// ActiveTripView passes it — the module holds no opinion about class spellings.
const AT_STATES = {
  toggleStateClass: { used: 'is-ok', unused: 'is-bad' },
  tagStateClass: { used: 'is-ok', unused: 'is-bad' }
};
const archivedUnused = audit.verdict(Object.assign({
  base: 'at-dw-audit', unused: true, editable: true,
  toggleAttrs: 'data-at-pack-toggle="Tent" data-at-pack-unused="1"',
  label: 'Unused', title: 'Change the answer: used \u2194 never used', iconHtml: '\u2696\uFE0F '
}, AT_STATES));
assert(/class="at-dw-audit-toggle is-bad"/.test(archivedUnused),
  'a never-used row wears the unused state class');
assert(/aria-pressed="false"/.test(archivedUnused),
  'a never-used row is NOT pressed (the flag follows the word on screen)');
assert(/data-at-pack-toggle="Tent"/.test(archivedUnused) && /title="Change the answer/.test(archivedUnused),
  'the surface keeps its own wiring attributes and title');
assert(archivedUnused.indexOf('>⚖️ Unused</button>') !== -1, 'the icon and the label travel together');

const archivedUsed = audit.verdict(Object.assign({ base: 'at-dw-audit', unused: false, editable: true, label: 'Used' }, AT_STATES));
assert(/class="at-dw-audit-toggle is-ok"/.test(archivedUsed), 'a used row wears the used state class');
assert(/aria-pressed="true"/.test(archivedUsed), 'a used row IS pressed');

// ── Read-only: a verdict, not a control ─────────────────────────────────────
const readOnly = audit.verdict(Object.assign({ base: 'at-dw-audit', unused: true, editable: false, label: 'Unused' }, AT_STATES));
assert(readOnly.indexOf('<span class="at-dw-audit-tag is-bad">') === 0,
  'a read-only row renders a TAG, never a button that cannot save');
assert(readOnly.indexOf('<button') === -1, '…and no button at all');

// ── The pack vocabulary: `.unused` on the button, `.used` on the tag ────────
const packToggle = audit.verdict({
  base: 'gp-em-dw', unused: false, editable: true, label: 'Used',
  toggleAttrs: 'data-gp-dw-toggle="1" data-gp-dw-name="Tent"',
  toggleStateClass: { used: '', unused: 'unused' },
  tagStateClass: { used: 'used', unused: 'unused' }
});
assert(packToggle.indexOf('<button type="button" class="gp-em-dw-toggle"') === 0,
  'the pack button carries no state class when the row is used');
assert(packToggle.indexOf('aria-pressed="true"') !== -1, 'and it is pressed');

const packTag = audit.verdict({
  base: 'gp-em-dw', unused: false, editable: false, label: 'Used',
  toggleStateClass: { used: '', unused: 'unused' },
  tagStateClass: { used: 'used', unused: 'unused' }
});
assert(packTag.indexOf('class="gp-em-dw-tag used"') !== -1,
  'the pack TAG keeps its explicit .used state (its tint is class-driven)');

// ── Escaping: the label is text, never markup ───────────────────────────────
const escaped = audit.verdict({ base: 'at-dw-audit', unused: true, editable: true, label: '<b>x</b>' });
assert(escaped.indexOf('&lt;b&gt;x&lt;/b&gt;') !== -1 && escaped.indexOf('<b>x</b>') === -1,
  'a caller-supplied label is escaped');

// ── Both surfaces route through it ──────────────────────────────────────────
const modalSrc = fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8');
const atSrc = fs.readFileSync(path.join(__dirname, '..', 'ActiveTripView.mjs'), 'utf8');
assert(/window\.DeadWeightAudit/.test(modalSrc),
  'the pack flow reads the shared verdict');
assert(/window\.DeadWeightAudit/.test(atSrc),
  'the archived review reads the same verdict');
assert(/verdict\(\{[\s\S]{0,200}?base: 'at-dw-audit'/.test(atSrc)
  && /verdict\(\{[\s\S]{0,300}?base: 'gp-em-dw'/.test(modalSrc),
  '…and each passes its own class vocabulary, not a copy of the other surface\'s');

process.stdout.write('DeadWeightAudit.tests.js: all assertions passed\n');

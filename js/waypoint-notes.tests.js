/**
 * js/waypoint-notes.tests.js — WaypointNote engine tests (PR-TF.5).
 * Pure Node — no DOM required. Run: node js/waypoint-notes.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'waypoint-notes.mjs'), 'utf8');

function load() {
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'waypoint-notes.mjs' });
  return sandbox.window.WaypointNote;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

const WN = load();

// ── normalizeNote ─────────────────────────────────────────────────────
t('normalizeNote trims and empties', () => {
  assert.strictEqual(WN.normalizeNote('  hello  '), 'hello');
  assert.strictEqual(WN.normalizeNote('   '), '');
  assert.strictEqual(WN.normalizeNote(null), '');
  assert.strictEqual(WN.normalizeNote(undefined), '');
  assert.strictEqual(WN.normalizeNote(42), '42');
});
t('normalizeNote caps at MAX_NOTE_LENGTH', () => {
  const long = 'x'.repeat(500);
  assert.strictEqual(WN.normalizeNote(long).length, WN.MAX_NOTE_LENGTH);
});

// ── hasNote ───────────────────────────────────────────────────────────
t('hasNote true only for non-empty string notes', () => {
  assert.strictEqual(WN.hasNote({ notes: 'water is slow' }), true);
  assert.strictEqual(WN.hasNote({ notes: '  ' }), false);
  assert.strictEqual(WN.hasNote({ notes: '' }), false);
  assert.strictEqual(WN.hasNote({}), false);
  assert.strictEqual(WN.hasNote(null), false);
});

// ── noteRowHtml (escaping!) ───────────────────────────────────────────
t('noteRowHtml renders nothing when empty', () => {
  assert.strictEqual(WN.noteRowHtml(''), '');
  assert.strictEqual(WN.noteRowHtml('   '), '');
  assert.strictEqual(WN.noteRowHtml(undefined), '');
});
t('noteRowHtml escapes user text (XSS at the output boundary)', () => {
  const html = WN.noteRowHtml('<script>alert(1)</script> & "quotes"');
  assert.ok(!html.includes('<script>'), 'no raw script tag');
  assert.ok(html.includes('&lt;script&gt;'), 'angle brackets escaped');
  assert.ok(html.includes('&amp;'), 'ampersand escaped');
  assert.ok(html.includes('&quot;'), 'quotes escaped');
});
t('noteRowHtml emits the mp-wp-note wrapper', () => {
  const html = WN.noteRowHtml('rocky trail');
  assert.ok(html.startsWith('<div class="mp-wp-note">'));
  assert.ok(html.includes('rocky trail'));
});

// ── editorHtml ────────────────────────────────────────────────────────
t('editorHtml escapes the existing note value', () => {
  const html = WN.editorHtml('</textarea><script>x</script>', {
    placeholder: 'Note…', save: 'Save', cancel: 'Cancel'
  });
  assert.ok(!html.includes('</textarea><script>'), 'no value breakout');
  assert.ok(html.includes('&lt;/textarea&gt;'), 'textarea close escaped');
});
t('editorHtml wires actions + delete only when label given', () => {
  const withDel = WN.editorHtml('', { save: 'Save', cancel: 'Cancel', deleteNote: 'Delete' });
  assert.ok(withDel.includes('data-note-action="save"'));
  assert.ok(withDel.includes('data-note-action="cancel"'));
  assert.ok(withDel.includes('data-note-action="delete"'));
  const noDel = WN.editorHtml('', { save: 'Save', cancel: 'Cancel' });
  assert.ok(!noDel.includes('data-note-action="delete"'));
});
t('editorHtml maxlength bound present', () => {
  const html = WN.editorHtml('', { save: 'Save', cancel: 'Cancel' });
  assert.ok(html.includes('maxlength="' + WN.MAX_NOTE_LENGTH + '"'));
});

// ── window bridge ─────────────────────────────────────────────────────
t('window bridge exposes the full API', () => {
  assert.strictEqual(typeof WN.normalizeNote, 'function');
  assert.strictEqual(typeof WN.hasNote, 'function');
  assert.strictEqual(typeof WN.noteRowHtml, 'function');
  assert.strictEqual(typeof WN.editorHtml, 'function');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);

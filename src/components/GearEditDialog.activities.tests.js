/**
 * GearEditDialog.activities.tests.js
 *
 * Best-For-Activity availability in the gear item dialog (user request):
 * - With the "Activities Customisation" plugin OFF every default activity
 *   pill shows (unchanged behavior).
 * - With the plugin ON only activities the user left enabled
 *   (activity_<Label> !== 'false') show, plus a custom-activity pill when
 *   one is defined (flat customActivityName key OR designer's
 *   td_custom_activity JSON — same two seams as tdHasCustomActivity).
 * - Stored selections whose pills are hidden are pruned from the hidden
 *   edit-gear-best-activity value, falling back to 'any'.
 *
 * The harness extracts the dialog's inline <script> (same as
 * gearAutofill.tests.js loadDialog), stubs globalShowSharedModal to capture
 * bodyHtml, and drives window.globalShowEditGearModal directly.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');

const DIALOG_SRC = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');
const SCRIPT_MATCH = DIALOG_SRC.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(SCRIPT_MATCH, 'GearEditDialog.html has an inline <script> block');

function makeDoc() {
  return {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    documentElement: { dataset: {} },
  };
}

function makeLs(seed) {
  const store = Object.assign({}, seed);
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

function openDialog(seed, itemData) {
  let captured = null;
  const fakeDoc = makeDoc();
  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    localStorage: makeLs(seed),
    document: fakeDoc,
    JSON,
    Math,
    Set,
    Array,
    String,
    Number,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    Storage: { agm: { getWeightUnit: () => 'g' } },
    setTimeout: () => {},
    window: null,
  };
  sandbox.window = sandbox;
  sandbox.globalSplitGearMultiValue = (v) =>
    String(v == null ? '' : v).split(';').map((s) => s.trim()).filter(Boolean);
  sandbox.globalEscapeEditGearTag = (v) => String(v);
  sandbox.globalDisplayablePhotoUrl = () => false;
  sandbox.globalValidProductUrl = () => false;
  sandbox.globalGetActiveDocument = () => fakeDoc;
  sandbox.globalShowSharedModal = (opts) => { captured = opts; };
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT_MATCH[1], sandbox, { filename: 'GearEditDialog-inline.js' });
  sandbox.window.globalShowEditGearModal(itemData, () => {});
  assert.ok(captured && typeof captured.bodyHtml === 'string', 'globalShowSharedModal received bodyHtml');
  return { html: captured.bodyHtml, opts: captured };
}

function pillIds(bodyHtml) {
  return (bodyHtml.match(/data-act="([^"]+)"/g) || [])
    .map((s) => s.replace('data-act="', '').replace('"', ''));
}

function hiddenActivityValue(bodyHtml) {
  const m = bodyHtml.match(/id="edit-gear-best-activity" value="([^"]*)"/);
  return m ? m[1] : null;
}

// ── CASE 1: plugin OFF → all five default pills, untouched stored value ──
{
  const { html: body } = openDialog({}, { name: 'x' });
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'running'],
    'plugin off shows every default activity'
  );
  assert.strictEqual(hiddenActivityValue(body), 'any', 'fresh create defaults to any');
}

// ── CASE 2: plugin ON + Run disabled + flat custom → filtered + custom pill ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Run: 'false', customActivityName: 'Kayaking' },
    { name: 'x', bestForActivity: 'running' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'custom'],
    'plugin on hides disabled Run and appends the custom activity pill'
  );
  assert.ok(body.includes('>✨ Kayaking</button>'), 'custom pill carries the user name');
  assert.strictEqual(
    hiddenActivityValue(body),
    'any',
    'stored running is pruned (pill hidden) and falls back to any'
  );
}

// ── CASE 3: plugin ON + Hike disabled, stored hiking;walk → walk survives ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Hike: 'false' },
    { name: 'x', bestForActivity: 'hiking;walk' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'walk', 'cycling', 'running'],
    'plugin on hides disabled Hike'
  );
  assert.strictEqual(hiddenActivityValue(body), 'walk', 'only hidden hiking is pruned');
}

// ── CASE 4: designer td_custom_activity JSON seam also counts ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', td_custom_activity: JSON.stringify({ name: 'Trail Running', intensity: 'high' }) },
    { name: 'x' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'running', 'custom'],
    'designer custom-activity seam surfaces the custom pill'
  );
  assert.ok(body.includes('>✨ Trail Running</button>'), 'custom pill shows the designer name');
}

// ── CASE 6: plugin explicitly OFF ignores per-activity toggles ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'false', activity_Run: 'false' },
    { name: 'x' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'walk', 'cycling', 'running'],
    'plugin explicitly off shows every default despite a disabled Run toggle'
  );
}

// ── CASE 5: custom pill is active when stored value already has it ──
{
  const { html: body } = openDialog(
    { plugin_activities: 'true', activity_Walk: 'false', customActivityName: 'Paddling' },
    { name: 'x', bestForActivity: 'custom' }
  );
  assert.deepEqual(
    pillIds(body),
    ['any', 'hiking', 'cycling', 'running', 'custom'],
    'walk hidden, custom shown'
  );
  assert.ok(
    body.includes('class="act-pill active" data-act="custom"'),
    'stored custom selection renders active'
  );
  assert.strictEqual(hiddenActivityValue(body), 'custom', 'custom selection survives');
}

// ── CASE 7: modal contract — fullscreen toggle on, persistence-driven ──
{
  const { opts } = openDialog({}, { name: 'x' });
  assert.strictEqual(opts.fullscreen, true, 'fullscreen toggle button (⛶) is emitted');
  assert.ok(
    !Object.prototype.hasOwnProperty.call(opts, 'initialFullscreen'),
    'no explicit initialFullscreen so the smc-fs-gear-edit-modal-overlay persisted choice drives the open state'
  );
}

console.log('GearEditDialog.activities.tests.js: all assertions passed');

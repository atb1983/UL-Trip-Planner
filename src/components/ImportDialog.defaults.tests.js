/**
 * ImportDialog.defaults.tests.js — the Load-defaults path, without a file.
 *
 * The Gear Closet's empty-state action generates the starter rows locally, so
 * the shared dialog must open on its verification preview (never the upload
 * zone), show the rows it is about to create, drive the existing importer with
 * progress, report the count, and call back so the empty state can repaint.
 *
 * Run with: node src/components/ImportDialog.defaults.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, 'ImportDialog.html'), 'utf8');
const start = html.indexOf('<script>');
const end = html.lastIndexOf('</script>');
assert.ok(start !== -1 && end > start, 'ImportDialog.html carries its dialog script');
const source = html.slice(start + '<script>'.length, end);

function makeElement(id) {
  return {
    id,
    style: {},
    innerHTML: '',
    innerText: '',
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    addEventListener() {},
    focus() {},
    querySelector() { return null; },
    remove() {},
  };
}

async function main() {
  const elements = new Map();
  const get = (id) => elements.get(id) || null;
  for (const id of [
    'onboarding-import-initial-view',
    'onboarding-import-preview-view',
    'onboarding-preview-summary',
    'onboarding-preview-list',
    'onboarding-preview-desc',
    'onboarding-import-results-view',
    'onboarding-results-text',
    'onboarding-progress-container',
    'onboarding-progress-status',
    'onboarding-progress-percent',
    'onboarding-progress-bar',
    'onboarding-preview-back',
    'onboarding-merge-label',
    'onboarding-merge-options',
  ]) {
    elements.set(id, makeElement(id));
  }

  const document = {
    getElementById: get,
    body: { insertAdjacentHTML() {} },
  };

  let imported = null;
  let completed = null;
  const window = {
    parent: null,
    top: null,
    globalGenerateSampleGearRows: () => [
      ['item', 'weight'],
      ['Tent', '1200'],
      ['Sleeping bag', '800'],
    ],
    globalImportDefaultGear: async (options) => {
      imported = options;
      if (typeof options.onProgress === 'function') options.onProgress(50, 'Syncing gear items...');
      return 2;
    },
    globalShowToast: () => {},
  };

  const sandbox = {
    window,
    document,
    console,
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'ImportDialog.html' });

  window.globalOpenOnboardingImportDialog({
    expectedType: 'gear',
    defaults: true,
    onComplete: (info) => { completed = info; },
  });

  assert.equal(get('onboarding-import-initial-view').style.display, 'none',
    'defaults mode skips the upload view');
  assert.equal(get('onboarding-import-preview-view').style.display, 'block',
    'defaults mode opens the verification preview');
  assert.ok(get('onboarding-preview-summary').innerHTML.includes('Starter gear items'),
    'the preview names the rows as starter gear, not as a file');
  assert.ok(get('onboarding-preview-list').innerHTML.includes('Tent')
    && get('onboarding-preview-list').innerHTML.includes('Sleeping bag'),
    'the preview lists the generated items that will be created');
  assert.equal(get('onboarding-preview-list').innerHTML.includes('🎒'), false,
    'gear rows are not stamped with the same backpack emoji regardless of item type');
  assert.equal(get('onboarding-preview-back').style.display, 'none',
    'defaults mode has no Back-to-upload control');
  assert.equal(get('onboarding-merge-options').style.display, 'none',
    'defaults mode does not offer a merge/replace choice it cannot apply');

  await window.globalStartProcessImport();

  assert.ok(imported && imported.clearFirst === false,
    'the dialog reuses the shared default importer');
  assert.equal(typeof imported.onProgress, 'function',
    'the importer drives the dialog progress bar');
  assert.ok(completed && completed.count === 2,
    'success reports the real imported count to the host');
  assert.ok(get('onboarding-results-text').innerHTML.includes('2'),
    'the success view states how many items were loaded');
  assert.equal(get('onboarding-import-results-view').style.display, 'block',
    'the results view replaces the preview after success');

  window.globalFinishImportFlow();
  assert.equal(completed.count, 2, 'Done does not repeat the success callback');

  console.log('ImportDialog.defaults.tests.js: defaults preview/import contract verified');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

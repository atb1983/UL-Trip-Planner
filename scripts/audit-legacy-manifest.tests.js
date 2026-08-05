#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'docs', 'legacy-manifest.json');
const CLI_PATH = path.join(PROJECT_ROOT, 'scripts', 'audit-legacy-manifest.mjs');

async function loadValidator() {
  return import('./audit-legacy-manifest.mjs');
}

(async () => {
  const { validateManifest } = await loadValidator();
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.deepEqual(validateManifest(manifest), [], 'current legacy manifest is valid');
  assert.equal(manifest.entries.find(entry => entry.path === 'fixtures/loader-tips-content.mjs').disposition,
    'canonical', 'canonical disposition remains explicitly supported');

  const staleRemovedPath = structuredClone(manifest);
  staleRemovedPath.removed[0].path = manifest.entries[0].path;
  const staleRemovedErrors = validateManifest(staleRemovedPath);
  assert.ok(staleRemovedErrors.some(error => error.includes('removed[0]: removed path still exists')),
    'removed entries must point to paths that are actually absent');

  const undeclaredDisposition = structuredClone(manifest);
  undeclaredDisposition.entries[0].disposition = 'quarantine';
  const dispositionErrors = validateManifest(undeclaredDisposition);
  assert.ok(dispositionErrors.some(error => error.includes('undeclared disposition: quarantine')),
    'entries cannot introduce an undeclared disposition');

  const outsidePath = structuredClone(manifest);
  outsidePath.entries[0].path = '../outside-repository.txt';
  const outsideErrors = validateManifest(outsidePath);
  assert.ok(outsideErrors.some(error => error.includes('must remain inside the repository')),
    'manifest paths must remain inside the repository');

  const cli = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, `manifest audit CLI exits 0: ${cli.stderr}`);
  assert.match(cli.stdout, /\[audit:legacy-manifest\] OK/);

  console.log('audit-legacy-manifest.tests.js: all assertions passed');
})().catch((error) => {
  console.error('audit-legacy-manifest.tests.js FAILED:', error);
  process.exit(1);
});

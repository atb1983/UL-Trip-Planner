#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'docs', 'legacy-manifest.json');
const CLI_PATH = path.join(PROJECT_ROOT, 'scripts', 'audit-legacy-manifest.mjs');
const cloneManifest = (manifest) => JSON.parse(JSON.stringify(manifest));

async function loadValidator() {
  return import('./audit-legacy-manifest.mjs');
}

(async () => {
  const { validateManifest } = await loadValidator();
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.deepEqual(validateManifest(manifest), [], 'current legacy manifest is valid');
  assert.equal(manifest.entries.find(entry => entry.path === 'fixtures/loader-tips-content.mjs').disposition,
    'canonical', 'canonical disposition remains explicitly supported');
  assert.ok(manifest.generatedMappings.some(mapping => mapping.source === 'src/views/index-shell.html'
    && mapping.output === 'public/index.html'), 'canonical index bundle mapping is declared');

  const staleRemovedPath = cloneManifest(manifest);
  staleRemovedPath.removed[0].path = manifest.entries[0].path;
  const staleRemovedErrors = validateManifest(staleRemovedPath);
  assert.ok(staleRemovedErrors.some(error => error.includes('removed[0]: removed path still exists')),
    'removed entries must point to paths that are actually absent');

  const undeclaredDisposition = cloneManifest(manifest);
  undeclaredDisposition.entries[0].disposition = 'quarantine';
  const dispositionErrors = validateManifest(undeclaredDisposition);
  assert.ok(dispositionErrors.some(error => error.includes('undeclared disposition: quarantine')),
    'entries cannot introduce an undeclared disposition');

  const outsidePath = cloneManifest(manifest);
  outsidePath.entries[0].path = '../outside-repository.txt';
  const outsideErrors = validateManifest(outsidePath);
  assert.ok(outsideErrors.some(error => error.includes('must remain inside the repository')),
    'manifest paths must remain inside the repository');

  const duplicateMapping = cloneManifest(manifest);
  duplicateMapping.generatedMappings[1].output = duplicateMapping.generatedMappings[0].output;
  const duplicateMappingErrors = validateManifest(duplicateMapping);
  assert.ok(duplicateMappingErrors.some(error => error.includes('duplicate output path')),
    'generated output paths must be unique');

  const missingMappingOutput = cloneManifest(manifest);
  missingMappingOutput.generatedMappings[0].output = 'public/not-generated.html';
  const missingMappingErrors = validateManifest(missingMappingOutput);
  assert.ok(missingMappingErrors.some(error => error.includes('generated output does not exist')),
    'generated mapping outputs must exist');

  const wrongExistingMappingOutput = cloneManifest(manifest);
  wrongExistingMappingOutput.generatedMappings[0].output = 'public/landing.html';
  const wrongExistingMappingErrors = validateManifest(wrongExistingMappingOutput);
  assert.ok(wrongExistingMappingErrors.some(error => error.includes('output does not match the bundle build configuration')),
    'existing but incorrect outputs must fail against build configuration');

  // The one fragment the builders still declare is MapView (the retired
  // logic-tuner and all-gear-manager pairs were removed from the manifest, so
  // there is no second fragment left to confuse the check with). It therefore
  // needs a fragment output that is wrong AND is not its own, and the bundle
  // list supplies the honest way to write that test: map the fragment at a
  // BUNDLE output. Pointing it at another fragment would now be a no-op, which
  // is the same false-green this file exists to prevent — the assertion below
  // counts, so an empty fragment list cannot make it pass.
  const fragmentMappings = manifest.generatedMappings.filter(mapping => mapping.kind === 'fragment');
  assert.equal(fragmentMappings.length, 1,
    'exactly one fragment pair is declared — a retired pair must not be re-added (MapView is the only one the builders emit)');
  const wrongExistingFragmentOutput = cloneManifest(manifest);
  // Through the CLONE's own mapping, not through the reference held above:
  // `fragmentMappings` holds references into `manifest`, so writing through it
  // would corrupt the fixture the next assertion validates.
  wrongExistingFragmentOutput.generatedMappings
    .find(mapping => mapping.kind === 'fragment').output = 'public/index.html';
  const wrongExistingFragmentErrors = validateManifest(wrongExistingFragmentOutput);
  assert.ok(wrongExistingFragmentErrors.some(error => error.includes('does not match the fragment build configuration')),
    'existing but incorrect fragment outputs must fail against build configuration');

  const equivalentPathDuplicate = cloneManifest(manifest);
  equivalentPathDuplicate.generatedMappings[1].output = 'public/./index.html';
  const equivalentPathErrors = validateManifest(equivalentPathDuplicate);
  assert.ok(equivalentPathErrors.some(error => error.includes('duplicate output path')),
    'equivalent output path spellings must be treated as duplicates');

  const duplicatePattern = cloneManifest(manifest);
  duplicatePattern.patterns[1].id = duplicatePattern.patterns[0].id;
  const duplicatePatternErrors = validateManifest(duplicatePattern);
  assert.ok(duplicatePatternErrors.some(error => error.includes('duplicate pattern id')),
    'pattern identifiers must be unique');

  const mappingSchemaInvalid = cloneManifest(manifest);
  delete mappingSchemaInvalid.generatedMappings[0].verification;
  const mappingSchemaErrors = validateManifest(mappingSchemaInvalid);
  assert.ok(mappingSchemaErrors.some(error => error.includes('schema/generatedMappings/0 must have required property')),
    'generated mappings must satisfy the manifest schema');

  const schemaInvalid = cloneManifest(manifest);
  delete schemaInvalid.description;
  const schemaErrors = validateManifest(schemaInvalid);
  assert.ok(schemaErrors.some(error => error.includes('schema(root) must have required property')),
    'schema-invalid manifests must fail the executable schema check');

  const windowsAbsolutePath = cloneManifest(manifest);
  windowsAbsolutePath.entries[0].path = 'C:/outside-repository.txt';
  const windowsPathErrors = validateManifest(windowsAbsolutePath);
  assert.ok(windowsPathErrors.some(error => error.includes('must remain inside the repository')),
    'Windows absolute paths must be rejected on every host platform');

  const cli = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, `manifest audit CLI exits 0: ${cli.stderr}`);
  assert.match(cli.stdout, /\[audit:legacy-manifest\] OK/);

  console.log('audit-legacy-manifest.tests.js: all assertions passed');
})().catch((error) => {
  console.error('audit-legacy-manifest.tests.js FAILED:', error);
  process.exit(1);
});

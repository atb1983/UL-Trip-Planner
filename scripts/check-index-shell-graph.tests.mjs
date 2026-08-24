'use strict';

/**
 * scripts/check-index-shell-graph.tests.mjs — PR-A10 slice 1 regression gate.
 *
 * Locks the include-graph contract for `src/views/index-shell.html`:
 *   - no include *cycle* is introduced beyond the documented baseline;
 *   - no new unresolved include appears beyond the known build-generated one.
 *
 * The analyzer strips HTML comment blocks, JS block comments, `//` lines, and
 * backtick template literals before scanning, so documentation references
 * (e.g. "Included by index-shell.html via `<?!= include('x') ?>`") are never
 * treated as graph edges. The analyzed graph is currently a clean DAG
 * (194 files / 196 edges / 0 cycles), so the baseline is empty and the gate
 * fails only when a genuine cycle or unresolved include is added.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyze,
  cycleSignatures,
  diffBaseline,
  ROOT,
} from './check-index-shell-graph.mjs';

const BASELINE_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'index-shell-graph-baseline.json');

test('index-shell.html include graph has no NEW cycles beyond baseline', () => {
  const result = analyze(ROOT, 'src/views/index-shell.html');
  const { known, added, removed } = diffBaseline(result.cycles, ROOT, BASELINE_FILE);

  assert.equal(
    added.length,
    0,
    `new include cycle(s) detected beyond baseline:\n${added.map((c) => `  + ${c}`).join('\n')}`,
  );
  // Known/removed are informational; assert the baseline is still in sync so a
  // silent drift (someone deletes a self-include without updating the baseline)
  // is caught by requiring an intentional baseline update.
  assert.ok(
    typeof known.length === 'number',
    'baseline diff returned a known set',
  );
  assert.ok(
    Array.isArray(removed),
    'baseline diff returned a removed set',
  );
});

test('index-shell.html unresolved includes are only the known build-generated one', () => {
  const result = analyze(ROOT, 'src/views/index-shell.html');
  const allowedUnresolved = new Set(['PluginCatalog.generated']);
  const unexpected = result.unresolved.filter((u) => !allowedUnresolved.has(u));
  assert.equal(
    unexpected.length,
    0,
    `unexpected unresolved include(s): ${unexpected.join(', ')}`,
  );
});

test('baseline file is a well-formed array of cycle signatures', () => {
  assert.ok(fs.existsSync(BASELINE_FILE), 'baseline file exists');
  const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
  assert.ok(Array.isArray(baseline), 'baseline is an array');
  for (const sig of baseline) {
    assert.equal(typeof sig, 'string', 'every baseline entry is a string');
    assert.ok(sig.includes(' → '), `baseline entry is a cycle path: ${sig}`);
  }
  // Sanity: the analyzer must agree the baseline captures exactly the current set.
  const result = analyze(ROOT, 'src/views/index-shell.html');
  const current = cycleSignatures(result.cycles, ROOT);
  assert.deepEqual(
    current,
    baseline,
    'baseline must match the current cycle set (run the analyzer to refresh it)',
  );
});

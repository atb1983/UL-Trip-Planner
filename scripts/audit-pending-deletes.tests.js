#!/usr/bin/env node
'use strict';

/**
 * scripts/audit-pending-deletes.tests.js — self-test for the cross-surface gate.
 * ============================================================================
 *
 * The gate is only worth having if it FAILS on the thing it claims to catch:
 *
 *   ▪ a vanished READ HALF (the exact defect) must fail — driven by mutating
 *     the REAL DiscoveryPanel text while the real registry is checked;
 *   ▪ an unregistered NEW delete seam must fail — driven with a synthetic match
 *     against the real registry;
 *   ▪ a shared record that stops building through the one helper, or a shell
 *     that loads the helper after its consumers, must fail;
 *   ▪ the ANTI-NO-OP floor must fail on a silent scan (zero matches, no read
 *     halves), because a detector that stops matching looks like a clean tree;
 *   ▪ and then the real tree runs: the registry covers every seam it finds, the
 *     entry point exits 0, and the counts sit above the floors.
 *
 * Run: node scripts/audit-pending-deletes.tests.js
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; console.log(`✔ ${msg}`); }
    else { this.failed++; this.failures.push(msg); console.log(`✖ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) { console.log('\nFailures:'); this.failures.forEach((f) => console.log('  - ' + f)); }
    return this.failed === 0;
  }
}

const realIo = {
  exists: (p) => fs.existsSync(path.join(ROOT, p)),
  read: (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'),
};

(async () => {
  const tester = new SimpleTester();
  const registry = await import(pathToFileURL(path.join(__dirname, 'pending-deletes-registry.mjs')).href);
  const audit = await import(pathToFileURL(path.join(__dirname, 'audit-pending-deletes.mjs')).href);
  const {
    SURFACES, MIN_SCANNED_MATCHES, MIN_SURFACES, MIN_READ_SURFACES, MIN_SHARED_RECORDS, HELPER,
    markerProblems, coverageProblems, registryShapeProblems, helperProblems, floorProblems,
  } = registry;
  const { runPendingDeletesAudit, scanTree } = audit;

  await tester.group('the registry describes every surface well enough to check it', (t) => {
    t.assert(registryShapeProblems(SURFACES).length === 0,
      `the shipped registry is well-formed (${SURFACES.length} surfaces, all kinds declared)`);
    const bad = registryShapeProblems([
      { id: 'x', kind: 'keyed-read', label: 'X', note: 'a note that is long enough to pass the length rule', writes: [{ file: 'a', marker: 'm' }], read: [], record: { key: 'k', owner: 'o' } },
    ]);
    t.assert(bad.some((p) => /MUST declare its read half/.test(p)),
      'a keyed-read surface with no read half is refused — that is the exact missing half the gate exists for');
    const dup = registryShapeProblems([
      { id: 'same', kind: 'server-only', label: 'A', note: 'a note that is long enough to pass the length rule', writes: [{ file: 'a', marker: 'm' }], read: [] },
      { id: 'same', kind: 'server-only', label: 'B', note: 'another note that is long enough to pass the rule', writes: [{ file: 'a', marker: 'm' }], read: [] },
    ]);
    t.assert(dup.some((p) => /duplicate surface id/.test(p)), 'duplicate ids are refused');
    const gap = registryShapeProblems([
      { id: 'g', kind: 'known-gap', label: 'G', note: 'too short', writes: [{ file: 'a', marker: 'm' }], read: [] },
    ]);
    t.assert(gap.some((p) => /known gap must state the gap/.test(p)),
      'a known gap must say where it is tracked, not just be named');
  });

  await tester.group('a vanished READ HALF fails against the real files', (t) => {
    t.assert(markerProblems(SURFACES, realIo).length === 0,
      'precondition: every declared marker and test file exists in the real tree');
    // MUTATION: the real DiscoveryPanel, with its dismissed filter removed.
    const mutantIo = {
      exists: realIo.exists,
      read: (p) => {
        const text = realIo.read(p);
        if (p === 'src/panels/DiscoveryPanel.mjs') {
          const mutated = text.replace('if (dismissed[approxKey]) continue;', '/* filter removed by mutation */');
          if (mutated === text) throw new Error('mutation does not apply — the marker moved');
          return mutated;
        }
        return text;
      },
    };
    const problems = markerProblems(SURFACES, mutantIo);
    t.assert(problems.some((p) => p.indexOf('discovery-bulk') !== -1 && /read marker has vanished/.test(p)),
      'removing the dismissed-cell filter is caught as a vanished read half');
    // And a surface whose regression test disappears is a stale registry.
    const noTestIo = {
      exists: (p) => (p === 'src/panels/DiscoveryPanel.dismissed.tests.js' ? false : realIo.exists(p)),
      read: realIo.read,
    };
    t.assert(markerProblems(SURFACES, noTestIo).some((p) => /regression test is missing/.test(p)),
      'a deleted regression suite fails the gate rather than quietly leaving the surface unchecked');
  });

  await tester.group('a NEW unregistered delete seam fails', (t) => {
    const synthetic = [{
      file: 'src/panels/BrandNewPanel.mjs', line: 12, token: '_bulkDelete(',
      text: '    _bulkDelete(ids);',
    }];
    const problems = coverageProblems(synthetic, SURFACES);
    t.assert(problems.length === 1 && /unregistered delete path/.test(problems[0]),
      'a delete seam with no registry entry is refused, naming the file and line');
    // A registered seam is covered by the same machinery…
    const covered = [{
      file: 'src/panels/DiscoveryPanel.mjs', line: 429, token: '_dismissPlaces(',
      text: '    _dismissPlaces(removed);',
    }];
    t.assert(coverageProblems(covered, SURFACES).length === 0,
      'a registered seam is covered');
    // …and this is not a no-op: the real scan has matches, all covered.
    const real = scanTree(realIo);
    t.assert(real.matches.length >= MIN_SCANNED_MATCHES,
      `the real scan finds delete seams (${real.matches.length} ≥ ${MIN_SCANNED_MATCHES})`);
    t.assert(coverageProblems(real.matches, SURFACES).length === 0,
      'every delete seam the real scan finds is registered');
  });

  await tester.group('the shared record must stay shared, and load first', (t) => {
    t.assert(helperProblems(SURFACES, realIo).length === 0,
      'precondition: the helper exists, bridges, and the shell includes it before both consumers');
    // MUTATION: the owner stops going through the one implementation.
    const unsharedIo = {
      exists: realIo.exists,
      read: (p) => (p === 'src/stores/gearClosetStore.mjs'
        ? realIo.read(p).replace(/window\.PendingDeletes/g, '/* bridge removed by mutation */')
        : realIo.read(p)),
    };
    t.assert(helperProblems(SURFACES, unsharedIo).some((p) => /no longer constructs through window\.PendingDeletes/.test(p)),
      'a shared-record owner that drops the bridge is caught — a private second implementation is the bug class');
    // MUTATION: the shell loads the helper AFTER its consumer.
    const orderIo = {
      exists: realIo.exists,
      read: (p) => {
        if (p !== HELPER.shell) return realIo.read(p);
        const text = realIo.read(p);
        const consumer = HELPER.beforeIncludes[0];
        return text.replace(HELPER.includeMarker, '<!-- moved -->').replace(consumer, consumer + '\n' + HELPER.includeMarker);
      },
    };
    const orderProblems = helperProblems(SURFACES, orderIo);
    t.assert(orderProblems.some((p) => /must load BEFORE/.test(p)),
      'a shell that loads the helper after the store is caught (the bridge would not exist yet)');
  });

  await tester.group('the anti-no-op floor refuses a silent scan', (t) => {
    t.assert(floorProblems([], SURFACES).length >= 1,
      'zero matches is a FAILURE, not a clean tree');
    t.assert(floorProblems([], []).length >= 3,
      'zero matches and no surfaces fails on every floor');
    const real = scanTree(realIo);
    t.assert(floorProblems(real.matches, SURFACES).length === 0,
      'precondition: the real tree is above every floor');
    t.assert(SURFACES.filter((s) => (s.read || []).length > 0).length >= MIN_READ_SURFACES,
      `the registry declares read halves above the floor (${MIN_READ_SURFACES})`);
    t.assert(SURFACES.length >= MIN_SURFACES &&
      SURFACES.filter((s) => s.record && s.record.shared).length >= MIN_SHARED_RECORDS,
      'the registry is above the surface and shared-record floors');
  });

  await tester.group('the shipped entry point runs green', (t) => {
    const result = runPendingDeletesAudit();
    t.assert(result.ok, `runPendingDeletesAudit() is green: ${result.problems.join('; ') || 'no problems'}`);
    t.assert(result.readHalfCount >= MIN_READ_SURFACES && result.surfaceCount >= MIN_SURFACES,
      `it reports the inventory (${result.surfaceCount} surfaces, ${result.readHalfCount} read halves)`);
    let cli = null;
    let threw = false;
    try {
      const out = execFileSync(process.execPath, [path.join(__dirname, 'audit-pending-deletes.mjs'), '--json'],
        { cwd: ROOT, encoding: 'utf8' });
      cli = JSON.parse(out);
    } catch (e) { threw = true; }
    t.assert(!threw && cli && cli.ok === true,
      'the CLI exits 0 and prints ok:true — this is the exact command check:all runs');
    t.assert(cli && cli.matches && cli.matches.length === result.matches.length,
      'the CLI and the in-process audit read the same tree');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();

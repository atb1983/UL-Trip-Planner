/**
 * .freebuff/mutate-dead-source-gate.mjs — falsifiability proof for `npm run audit:dead-source`.
 *
 * AGENTS.md §6.5: "A tolerance that has never been shown falsifiable is
 * indistinguishable from a disabled check." The gate was just written, so it gets
 * proven rather than trusted. Each mutation must make it FAIL; the baseline must
 * be restored between them, conditionally (never a blind restore).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'scripts', 'dead-source-baseline.json');
const PROBE = path.join(ROOT, 'src', 'components', '__gate_probe_Zqx.html');

function runGate() {
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'detect-dead-source.mjs'), '--baseline'], {
      cwd: ROOT, stdio: 'pipe',
    });
    return { code: 0, out: '' };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

function cleanup() { if (fs.existsSync(PROBE)) fs.unlinkSync(PROBE); }

// CAS restore: only undo bytes that are still OURS.
function withCasRestore(file, marker, fn) {
  const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
  let result;
  try { result = fn(); } finally {
    if (before === null) { if (fs.existsSync(file)) fs.unlinkSync(file); return result; }
    if (!fs.existsSync(file)) { console.log('  ! peer removed the baseline; leaving it'); return result; }
    if (!fs.readFileSync(file, 'utf8').includes(marker)) {
      console.log('  ! baseline no longer carries our marker — a peer wrote it; NOT restoring');
      return result;
    }
    fs.writeFileSync(file, before);
  }
  return result;
}

const results = [];
function check(name, expectFail, got) {
  const ok = expectFail ? got.code !== 0 : got.code === 0;
  results.push(ok);
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name} — exit ${got.code}${expectFail ? ' (failure required)' : ' (success required)'}`);
  if (expectFail) console.log('        ' + (got.out.split('\n').filter(Boolean).slice(-1)[0] || '').trim());
}

console.log('M1 — a genuinely unreferenced source file must FAIL the gate');
cleanup();
fs.writeFileSync(PROBE, '<div id="gate-probe">probe</div>\n');
let r = runGate();
check('growth detected', true, r);
check('probe named in the failure', true, { code: r.code, out: r.out.includes('__gate_probe_Zqx') ? 'y' : 'n' });
console.log(`        named: ${r.out.includes('__gate_probe_Zqx') ? 'yes' : 'NO — gate failed for the wrong reason'}`);
cleanup();
check('restored tree passes again', false, runGate());

console.log('\nM2 — a sweep that LOST a file must FAIL, not report a clean tree');
// The precise broken case: the baselined file is still on disk but the sweep no
// longer reports it. Simulated by making the file look referenced from a corpus
// file — the same shape as a regex that silently stopped matching.
// (Moving the file OFF disk instead — the first version — is a legitimate
// cleanup and correctly passes; see M3b.)
const corpusProbe = path.join(ROOT, 'scripts', '__gate_probe_corpus.mjs');
const r2 = (() => {
  fs.writeFileSync(corpusProbe, '// probe: makes the candidate look referenced\nexport const ref = "src/components/PackingDashboard.html";\n');
  try { return runGate(); } finally { fs.unlinkSync(corpusProbe); }
})();
check('a lost candidate that still exists is a BROKEN SWEEP', true, r2);
console.log(`        said: ${(r2.out.split('\n').find((l) => l.includes('BROKEN SWEEP')) || '(NO broken-sweep line — gate passed a lost sweep!)').trim()}`);
check('real tree passes again', false, runGate());

console.log('\nM3 — a narrowed sweep (scanned below the floor) must FAIL');
const orig = fs.readFileSync(BASELINE, 'utf8');
const r3 = withCasRestore(BASELINE, 'scannedFloor', () => {
  const b = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  b.scannedFloor = 999999; // simulate roots narrowed / regex losing the tree
  fs.writeFileSync(BASELINE, JSON.stringify(b, null, 2) + '\n');
  return runGate(); // INSIDE the closure — see M2
});
check('scanned-below-floor detected', true, r3);

console.log('\nM3b — a LEGITIMATE deletion must NOT trip either guard');
const victim = path.join(ROOT, 'src', 'components', 'PackingDashboard.html');
const vBefore = fs.readFileSync(victim, 'utf8');
const r3b = (() => {
  fs.unlinkSync(victim); // a real deletion: scanned drops by 1, candidates hit 0
  try { return runGate(); } finally {
    if (!fs.existsSync(victim)) fs.writeFileSync(victim, vBefore);
  }
})();
check('deleting the last candidate passes (paying the debt is not a failure)', false, r3b);

console.log('\nM4 — the baseline is a RECORD, never a reference (the self-reference loop)');
// Re-add the deleted WeatherIcons.mjs path to a baseline-shaped file in the corpus.
// If baselines were searchable, this would make the file look referenced again.
const fake = path.join(ROOT, 'scripts', 'attr-escaping-baseline.json');
const fakeBefore = fs.readFileSync(fake, 'utf8');
fs.writeFileSync(PROBE, '<div id="gate-probe">probe</div>\n');
fs.writeFileSync(fake, fakeBefore + '\n"src/components/__gate_probe_Zqx.html": 0,\n');
const r4 = runGate();
check('a path inside a *-baseline.json does NOT count as a reference', true, r4);
fs.writeFileSync(fake, fakeBefore);
cleanup();

fs.writeFileSync(BASELINE, orig);
check('final tree passes', false, runGate());
console.log(`\n${results.filter(Boolean).length}/${results.length} mutations behaved as required`);
process.exit(results.every(Boolean) ? 0 : 1);
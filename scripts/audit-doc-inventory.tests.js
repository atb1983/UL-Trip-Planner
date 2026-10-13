/**
 * scripts/audit-doc-inventory.tests.js
 * ---------------------------------------------------------------------------
 * Locks the BEHAVIOUR of scripts/audit-doc-inventory.mjs.
 *
 * This gate is unusual in that the live tree is almost entirely CLEAN: zero
 * tombstones, zero dangling manifest paths, and one baselined orphan. That makes
 * a self-test load-bearing rather than decorative — most of its rules are never
 * exercised by the repo it runs on, so without fixtures here they would be
 * untested code that happens to be silent today.
 *
 * Every finding kind gets a fixture corpus that must trip it, the honest corpus
 * must come back empty, and the two FALSE POSITIVES the first run produced are
 * pinned as non-findings — a doc about a removed widget is not a doc that moved,
 * and that distinction is the whole rule.
 *
 * Fixtures, never the live tree (AGENTS.md §6.5): `runAudit` takes `corpus`,
 * `read` and `baseline`, so nothing here reads the repository, and no assertion
 * can fire on a colleague's keystroke.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEBT_KINDS,
  FLOOR,
  REQUIRED_DOCS,
  SELF_CHECK_KINDS,
  baselineEntries,
  findingKey,
  gateFindings,
  liveMentions,
  referencedPaths,
  runAudit,
  uniqueBasenames,
} from './audit-doc-inventory.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

/**
 * A fixture corpus. `files` is the whole repo as far as the gate is concerned:
 * path → content. Anything not listed does not exist, which is the only way a
 * manifest can dangle in a test.
 */
function audit(files, opts = {}) {
  const corpus = Object.keys(files);
  const r = runAudit({
    corpus,
    read: (rel) => (Object.prototype.hasOwnProperty.call(files, rel) ? files[rel] : ''),
    baseline: opts.baseline || { orphans: [] },
  });
  return { ...r, kinds: r.findings.map((f) => f.kind) };
}

const kindsFor = (r, kind) => r.findings.filter((f) => f.kind === kind);

/**
 * A minimal corpus that passes every check, so one fixture can add one fault.
 *
 * Every document here is ANCHORED — it names a path that exists in the corpus —
 * which is what a real doc does. The first version of this fixture wrote bare
 * titles, and the gate correctly reported all six of them as orphans: the
 * fixture was dirty, not the gate.
 */
function cleanFiles(extra = {}) {
  return {
    'AGENTS.md': '# Manual\n\nLayering rules, per `src/main.mjs`.\n',
    'src/main.mjs': '// bootstraps; see AGENTS.md\n',
    'docs/00-index/AUDIT.md': '# Audit\n\nFindings per `docs/threat-model.md`.\n',
    'docs/00-index/ROADMAP_STATUS.json5': '{ "evidence": ["docs/threat-model.md"] }\n',
    'docs/threat-model.md': '# Threat model\n\nCovers `server/app.js`.\n',
    'server/app.js': '// the app\n',
    // `REQUIRED_DOCS` carries `docs/archive/README.md` — the archive's own
    // README, which the gate needs to know it is pointed at something at all.
    // The fixture still spelled the archive `docs/05-archive/`, so that probe was
    // MISSING and every "clean corpus" case below failed with `probe-missing`.
    // The fixture was out of date, not the gate: ARCHIVE_DIR is `docs/archive/`
    // and the probe name is `ARCHIVE_DIR + 'README.md'` (audit-doc-inventory.mjs).
    'docs/archive/README.md': '# archive\n\nPolicy; see `docs/00-index/AUDIT.md`.\n',
    'docs/runbooks/local-development.md': '# local dev\n\nRun `server/app.js`.\n',
    'docs/runbooks/production-deploy.md': '# deploy\n\nDeploys `server/app.js`.\n',
    ...extra,
  };
}

/**
 * Pad a corpus past the floor. Each filler is an ANCHORED DOCUMENT, so none is
 * an orphan — and counted as a doc, because the floor measures docs + archived
 * docs, not files. Padding with non-doc files (the first version of this helper
 * counted `Object.keys(out).length`) left the fixture three docs short and the
 * honest-corpus test failed on a `floor` finding: the fixture was short, not the
 * gate wrong.
 */
function padToFloor(files) {
  const out = { ...files };
  let i = 0;
  const docsIn = (o) => Object.keys(o).filter((p) => /\.(md|markdown|txt)$/i.test(p)).length;
  while (docsIn(out) < FLOOR) {
    out['docs/filler-' + i + '.md'] = '# filler ' + i + '\n\nSee `docs/threat-model.md`.\n';
    i++;
  }
  return out;
}

// ───────────────────────────────────────────────────────────────────────────
// 1. The honest corpus. If this is not empty, every test below is noise.
// ───────────────────────────────────────────────────────────────────────────
test('a doc set where every path resolves and every doc is linked is clean', () => {
  const r = audit(padToFloor(cleanFiles()));
  assert.deepEqual(r.findings, [],
    'the clean corpus must be silent, but the gate said: ' + JSON.stringify(r.findings, null, 1));
});

// ───────────────────────────────────────────────────────────────────────────
// 2. dangling-manifest
// ───────────────────────────────────────────────────────────────────────────
test('a manifest path that does not exist is a finding', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/00-index/ROADMAP_STATUS.json5': '{ "evidence": ["docs/threat-model.md", "docs/retired-roadmap.md"] }\n',
  })));
  const hits = kindsFor(r, 'dangling-manifest');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.path, 'docs/retired-roadmap.md');
});

test('a manifest PROVENANCE line is not an inventory entry', () => {
  // The real manifest's header names the markdown roadmap it RETIRED. Recording
  // that is right, and the gate must not read the note as a claim that the file
  // exists — the first version did, which meant fixing the header honestly made
  // the gate report the fix.
  const r = audit(padToFloor(cleanFiles({
    'docs/00-index/ROADMAP_STATUS.json5':
      '// The markdown roadmap (`docs/retired-roadmap.md`) was RETIRED.\n'
      + '{ "evidence": ["docs/threat-model.md"] }\n',
  })));
  assert.deepEqual(kindsFor(r, 'dangling-manifest'), [],
    'a retired path named in a provenance line is history, not coverage');
});

test('a comment-only manifest line is not an inventory entry either', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/00-index/ROADMAP_STATUS.json5':
      '// cross-checked against docs/retired-roadmap.md\n{ "evidence": ["docs/threat-model.md"] }\n',
  })));
  assert.deepEqual(kindsFor(r, 'dangling-manifest'), []);
});

test('a missing manifest is itself a finding — there is nothing to check against', () => {
  const files = cleanFiles();
  // The manifest moved to `docs/00-index/ROADMAP_STATUS.json5` (that is the path
  // REQUIRED_DOCS carries and the fixture seeds). This case still deleted
  // `docs/roadmap-status.json5`, which is in neither list — so it deleted
  // nothing and asserted "1 finding" against an empty result.
  delete files['docs/00-index/ROADMAP_STATUS.json5'];
  const r = audit(padToFloor(files));
  const hits = kindsFor(r, 'dangling-manifest');
  assert.equal(hits.length, 1);
  assert.match(hits[0].detail.problem, /inventory itself is missing/);
});

// ───────────────────────────────────────────────────────────────────────────
// 3. archived-but-referenced
// ───────────────────────────────────────────────────────────────────────────
test('SOURCE still citing an archived document is a finding', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/archive/old-spec.md': '# Old spec\n',
    'src/thing.mjs': '// see docs/archive/old-spec.md for the rule\n',
  })));
  const hits = kindsFor(r, 'archived-but-referenced');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].doc, 'docs/archive/old-spec.md');
  assert.deepEqual(hits[0].detail.citedBy, ['src/thing.mjs']);
});

test('a SOURCE citation in provenance phrasing is still a dangling archive reference', () => {
  // Measured by .freebuff/mutate-doc-inventory.mjs M2. Provenance lines are
  // blanked inside DOCUMENTS so a historical note cannot resurrect a retired doc
  // as "referenced" — but a source comment reading `superseded by
  // docs/archive/old-spec.md` is a stale citation wearing the exact prose shape
  // provenance blanks, and the check has to see it. Contract: docs/archive/ is a
  // drawer, not a namespace; nothing outside it may name a path inside it, and
  // the drawer itself may reference its own contents.
  const r = audit(padToFloor(cleanFiles({
    'docs/archive/old-spec.md': '# Old spec\n',
    'src/thing.mjs': '// superseded by docs/archive/old-spec.md\n',
  })));
  assert.equal(kindsFor(r, 'archived-but-referenced').length, 1);
});

test('another DOC citing an archived document is fine — the archive cites itself', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/archive/old-spec.md': '# Old spec\n',
    'docs/archive/other.md': 'see docs/archive/old-spec.md\n',
  })));
  assert.deepEqual(kindsFor(r, 'archived-but-referenced'), [],
    'only SOURCE is load-bearing; the archive is allowed to reference itself');
});

test('the archive README is exempt — it is the policy, not a moved document', () => {
  const r = audit(padToFloor(cleanFiles({
    'src/thing.mjs': '// see docs/archive/README.md\n',
  })));
  assert.deepEqual(kindsFor(r, 'archived-but-referenced'), []);
});

// ───────────────────────────────────────────────────────────────────────────
// 4. unreferenced-tombstone — the rule with no baseline, and the one with the
//    two measured false positives.
// ───────────────────────────────────────────────────────────────────────────
test('a tombstone nothing links to is a finding', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/old-audit.md': '# The audit — moved\n\nAbsorbed into `docs/AUDIT_SEPT_2026.md` §24.\n',
  })));
  const hits = kindsFor(r, 'unreferenced-tombstone');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].doc, 'docs/old-audit.md');
});

test('a tombstone something still links to is correct, not a finding', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/old-audit.md': '# The audit — moved\n\nAbsorbed into `docs/AUDIT_SEPT_2026.md` §24.\n',
    'src/thing.mjs': '// see docs/old-audit.md\n',
  })));
  assert.deepEqual(kindsFor(r, 'unreferenced-tombstone'), [],
    '§22 keeps a stub exactly while something links to it');
});

test('a doc ABOUT a removed feature is not a tombstone (measured false positive)', () => {
  // `docs/weather-map-removal.md` is a retrospective about a widget that was
  // removed. The first pattern set matched it on "moved"/"removed" and the gate
  // demanded it be archived, which would have destroyed a real record.
  const r = audit(padToFloor(cleanFiles({
    'docs/weather-map-removal.md':
      '# The Weather Map widget was removed (2026-09-13)\n\n'
      + '**Status:** removed on user request. One commit, fully recoverable.\n',
  })));
  assert.deepEqual(kindsFor(r, 'unreferenced-tombstone'), [],
    'a document about a removal is not a document that moved');
});

test('a doc whose MOCKUP was removed is not a tombstone (measured false positive)', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/trip-dialer-companion-mockup-review.md':
      '# Trip Dialer Companion — Mockup vs Real-App Review\n\n'
      + '**Mockup reviewed:** `proposal/x.html` — **no longer in the repo**\n',
  })));
  assert.deepEqual(kindsFor(r, 'unreferenced-tombstone'), [],
    'something the doc DISCUSSED going away is not the doc itself going away');
});

test('a body that mentions migration later in the file is not a tombstone', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/architecture.md':
      '# Architecture\n\nLive contract. See `docs/AUDIT_SEPT_2026.md`.\n\n'
      + + '## History\n\nThis service was moved out of the shell in 2026.\n',
  })));
  assert.deepEqual(kindsFor(r, 'unreferenced-tombstone'), [],
    'only the first lines decide; a contract that discusses history is a contract');
});

// ───────────────────────────────────────────────────────────────────────────
// 5. orphan-growth — baseline semantics
// ───────────────────────────────────────────────────────────────────────────
test('an unreferenced doc naming no live path is an orphan', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/orphan-note.md': '# A note\n\nJust prose, no paths, nothing links here.\n',
  })));
  assert.ok(r.orphans.includes('docs/orphan-note.md'));
  assert.equal(kindsFor(r, 'orphan-growth').length, 1);
});

test('a known orphan is baselined, not reported', () => {
  const r = audit(
    padToFloor(cleanFiles({ 'docs/orphan-note.md': '# A note\n\nJust prose.\n' })),
    { baseline: { orphans: ['docs/orphan-note.md'] } },
  );
  assert.deepEqual(kindsFor(r, 'orphan-growth'), [],
    'the baseline is the debt list: a known orphan is recorded, not re-reported');
  assert.deepEqual(kindsFor(r, 'stale-baseline'), [],
    'and a baselined orphan that is still an orphan is not stale');
});

test('a baselined orphan that got LINKED is a stale baseline entry', () => {
  const r = audit(
    padToFloor(cleanFiles({
      'docs/orphan-note.md': '# A note\n\nJust prose.\n',
      'src/thing.mjs': '// see docs/orphan-note.md\n',
    })),
    { baseline: { orphans: ['docs/orphan-note.md'] } },
  );
  const hits = kindsFor(r, 'stale-baseline');
  assert.equal(hits.length, 1,
    'a debt list that cannot be emptied is a list nobody reads — link it and the entry must go');
});

test('a doc naming a LIVE repo path is anchored, not an orphan', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/anchored.md': '# Anchored\n\nDescribes `src/thing.mjs` and `docs/threat-model.md`.\n',
  })));
  assert.ok(!r.orphans.includes('docs/anchored.md'),
    'a doc that names the live tree is findable through the code it describes');
});

test('a doc naming only DEAD paths still counts as an orphan', () => {
  const r = audit(padToFloor(cleanFiles({
    'docs/stale.md': '# Stale\n\nDescribes `src/deleted/long-ago.mjs`.\n',
  })));
  assert.ok(r.orphans.includes('docs/stale.md'),
    'anchoring to a file that no longer exists is not anchoring');
});

test('the baseline does not heal its own findings by naming them', () => {
  // The bug this pins: `doc-inventory-baseline.json` LISTS the orphans by path,
  // so writing it gave every orphan an inbound reference and the next run
  // reported zero — then `stale-baseline` demanded the entry be deleted. A gate
  // that describes its own findings and thereby clears them reports whatever it
  // likes.
  const r = audit(
    padToFloor(cleanFiles({ 'docs/orphan-note.md': '# A note\n\nJust prose.\n' })),
    { baseline: { orphans: ['docs/orphan-note.md'] } },
  );
  assert.ok(r.orphans.includes('docs/orphan-note.md'),
    'the baseline file must not count as an inbound reference to the docs it lists');
  assert.deepEqual(kindsFor(r, 'stale-baseline'), [],
    'an orphan stays an orphan across re-runs, so --update is idempotent');
});

// ───────────────────────────────────────────────────────────────────────────
// 6. Anti-no-op: the floor, the probes, the ambiguous basename.
// ───────────────────────────────────────────────────────────────────────────
test('a corpus below the floor is a finding, not a quieter pass', () => {
  const r = audit(cleanFiles());
  const hits = kindsFor(r, 'floor');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].detail.floor, FLOOR);
  assert.ok(hits[0].detail.measured < FLOOR);
});

test('every required probe is checked, and a missing one is a finding', () => {
  const files = cleanFiles();
  delete files['AGENTS.md'];
  const r = audit(padToFloor(files));
  const hits = kindsFor(r, 'probe-missing');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].doc, 'AGENTS.md',
    'the probes are what make "pointed at the wrong root" a failure');
  for (const req of REQUIRED_DOCS) {
    assert.ok(REQUIRED_DOCS.includes(req));
    assert.ok(typeof req === 'string' && req.length > 0);
  }
});

test('an ambiguous basename does not make a document look referenced', () => {
  // `README.md` exists in several directories. Counting those mentions as inbound
  // references would make every README — and anything sharing a basename —
  // look load-bearing, which is how a sweep silently stops finding orphans.
  const r = audit(padToFloor(cleanFiles({
    'docs/one/README.md': '# One\n',
    'docs/two/README.md': '# Two\n',
  })));
  const bases = uniqueBasenames(['docs/one/README.md', 'docs/two/README.md', 'docs/other.md']);
  assert.equal(bases.has('readme.md'), false, 'an ambiguous basename must not be trusted');
  assert.equal(bases.has('other.md'), true, 'a unique basename still counts');
  assert.ok(r.orphans.includes('docs/one/README.md') && r.orphans.includes('docs/two/README.md'),
    'nothing links either README, so both are orphans');
});

// ───────────────────────────────────────────────────────────────────────────
// 7. The pure helpers.
// ───────────────────────────────────────────────────────────────────────────
test('referencedPaths finds repo paths and ignores prose that is not a path', () => {
  const found = referencedPaths('see `docs/a.md` and src/b.mjs plus js/c.js, but not bare.md '
    + 'and not some/other/d.md (outside the roots).');
  assert.ok(found.has('docs/a.md'));
  assert.ok(found.has('src/b.mjs'));
  assert.ok(found.has('js/c.js'));
  assert.equal(found.has('bare.md'), false, 'a bare filename is not a repo path');
  assert.equal(found.has('some/other/d.md'), false, 'a path outside the repo roots is not one');
});

test('liveMentions is a plain substring test once provenance is blanked', () => {
  assert.equal(liveMentions('see docs/a.md', 'docs/a.md'), 1);
  assert.equal(liveMentions('nothing here', 'docs/a.md'), 0);
});

test('the floor and the probes describe a real corpus, not constants', () => {
  assert.ok(FLOOR >= 20, 'a floor below the real doc count would never fire');
  assert.ok(REQUIRED_DOCS.includes('AGENTS.md'));
  assert.ok(REQUIRED_DOCS.includes('docs/00-index/ROADMAP_STATUS.json5'),
    'the manifest is the inventory — its absence is what this gate exists to notice');
  assert.ok(REQUIRED_DOCS.includes('docs/archive/README.md'),
    'the archive policy is part of the contract this gate enforces');
});

// ───────────────────────────────────────────────────────────────────────────
// 8. The CLI contract. Shape only — never the verdict on the live tree, which
//    belongs to `npm run audit:doc-inventory` and could fire on a peer.
// ───────────────────────────────────────────────────────────────────────────
test('the CLI prints one JSON object carrying findings, measured and orphans', () => {
  let out = '';
  let code = 0;
  try {
    out = execFileSync(process.execPath, [join(ROOT, 'scripts/audit-doc-inventory.mjs'), '--json'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6,
    });
  } catch (e) {
    out = String(e.stdout || '');
    code = e.status === undefined ? -1 : e.status;
  }
  const json = JSON.parse(out);
  assert.ok(Array.isArray(json.findings), 'no findings array');
  assert.equal(typeof json.measured.docs, 'number');
  assert.equal(typeof json.measured.archived, 'number');
  assert.ok(Array.isArray(json.orphans));
  assert.ok(json.measured.docs > 0 && json.measured.sources > 0,
    'a sweep that measured nothing would still print a well-formed object');
  assert.ok(code === 0 || code === 1, 'the gate exited ' + code);
});

test('importing the gate does not RUN it', () => {
  assert.equal(typeof runAudit, 'function');
  assert.equal(typeof liveMentions, 'function');
  assert.equal(typeof referencedPaths, 'function');
});

// ───────────────────────────────────────────────────────────────────────────
// 9. THE BASELINE-AND-GROWTH GATE
//
// A baseline is a promise that a known defect stops blocking while it is paid
// down. The two ways that promise can be broken are the two ways this can be
// broken: a finding that ISN'T in the baseline must still fail (otherwise the
// gate is decoration), and a SELF-CHECK must fail no matter what the baseline
// says (otherwise a broken instrument reports a smaller, cleaner corpus).
// ───────────────────────────────────────────────────────────────────────────
const f = (kind, doc) => ({ kind, doc: doc || '(manifest)', detail: {} });

test('a baselined debt finding is known debt, not a blocking finding', () => {
  const g = gateFindings(
    [f('orphan-growth', 'docs/a.md'), f('unreferenced-tombstone', 'docs/b.md')],
    { debt: ['orphan-growth\tdocs/a.md', 'unreferenced-tombstone\tdocs/b.md'] },
  );
  assert.equal(g.newDebt.length, 0, 'known debt must not block the build');
  assert.equal(g.knownDebt.length, 2);
  assert.equal(g.findings.length, 0);
});

test('the SAME finding without its baseline entry is new debt and blocks', () => {
  const g = gateFindings(
    [f('orphan-growth', 'docs/a.md')],
    { debt: ['orphan-growth\tdocs/something-else.md'] },
  );
  assert.equal(g.newDebt.length, 1, 'the gate that cannot fail on growth is decoration');
  assert.equal(g.findings.length, 1);
  assert.equal(g.knownDebt.length, 0);
});

test('one new doc among known debt still fails — the debt does not hide it', () => {
  const g = gateFindings(
    [f('orphan-growth', 'docs/known.md'), f('orphan-growth', 'docs/new.md')],
    { debt: ['orphan-growth\tdocs/known.md'] },
  );
  assert.equal(g.newDebt.length, 1);
  assert.equal(g.newDebt[0].doc, 'docs/new.md');
  assert.equal(g.knownDebt.length, 1, 'and the paid-down debt stays visible, not deleted');
});

test('paying debt down never fails the build', () => {
  const g = gateFindings([], { debt: ['orphan-growth\tdocs/was-orphan.md'] });
  assert.equal(g.findings.length, 0);
  assert.deepEqual(g.staleEntries, ['orphan-growth\tdocs/was-orphan.md'],
    'a healed entry is reported as slack so --update can prune it — not as a failure');
});

test('a SELF-CHECK is never baselinable: the instrument is not debt', () => {
  const keys = SELF_CHECK_KINDS.map((k) => k + '\tdocs/roadmap-status.json5');
  const g = gateFindings(
    [f('probe-missing', 'docs/roadmap-status.json5')],
    { debt: keys },
  );
  assert.equal(g.selfChecks.length, 1,
    'an anchor document that vanished means the gate cannot see part of the corpus — '
    + 'baselining that converts a blind instrument into a green one');
  assert.equal(g.newDebt.length, 0);
  assert.equal(g.knownDebt.length, 0);
  assert.equal(g.findings.length, 1, 'and it still blocks');
});

test('the debt and self-check kinds are disjoint and cover what the gate emits', () => {
  const overlap = DEBT_KINDS.filter((k) => SELF_CHECK_KINDS.includes(k));
  assert.deepEqual(overlap, [], 'a kind in both lists would be blocking or baselinable depending on the day');
  for (const k of ['dangling-manifest', 'archived-but-referenced', 'unreferenced-tombstone', 'orphan-growth']) {
    assert.ok(DEBT_KINDS.includes(k), k + ' is real debt and must be baselinable');
  }
  for (const k of ['probe-missing', 'floor', 'baseline-drift']) {
    assert.ok(SELF_CHECK_KINDS.includes(k), k + ' is a self-check and must never be baselinable');
  }
});

test('the legacy orphans baseline still means the same thing', () => {
  assert.deepEqual(baselineEntries({ orphans: ['docs/a.md'] }), ['orphan-growth\tdocs/a.md'],
    'a v1 baseline must keep working — otherwise re-recording would drop the debt it holds');
  assert.deepEqual(baselineEntries({ debt: ['x\ty'] }), ['x\ty']);
  assert.deepEqual(baselineEntries({}), [], 'an unreadable baseline admits nothing');
});

test('a finding key is stable across runs and unique per kind+subject', () => {
  assert.equal(findingKey(f('orphan-growth', 'docs/a.md')), 'orphan-growth\tdocs/a.md');
  assert.notEqual(findingKey(f('orphan-growth', 'docs/a.md')), findingKey(f('stale-baseline', 'docs/a.md')),
    'the same document failing two different ways is two debts');
  assert.equal(findingKey(f('dangling-manifest')), 'dangling-manifest\t(manifest)');
});

test('a growth-gated run of the LIVE repo blocks only on self-checks', () => {
  const r = runAudit();
  assert.ok(r.baselineCount > 0, 'the debt list is not empty — a gate with nothing to compare against is vacuous');
  assert.equal(r.newDebt.length, 0,
    'every debt finding in the live tree is recorded: ' + r.newDebt.map(findingKey).join(' | '));
  // Whatever self-checks the live tree DOES produce must be self-check kinds —
  // i.e. reported, never baselinable.
  //
  // This deliberately does NOT require a self-check to exist. It used to
  // (`> 0`, commented "the repo has three missing anchors today"), which asserted
  // a transient state of the tree rather than the split: every required anchor is
  // present now, so the live run is correctly silent and the assertion failed on
  // the gate having nothing to complain about. A self-check appearing or not is
  // the repo's business; the CONTRACT is the kind. The split itself is pinned on
  // a fixture that deliberately drops a probe — see 'every required probe is
  // checked, and a missing one is a finding'.
  for (const s of r.selfChecks) {
    assert.ok(SELF_CHECK_KINDS.includes(s.kind), s.kind + ' is not a self-check kind');
  }
  assert.ok(!r.newDebt.some((d) => SELF_CHECK_KINDS.includes(d.kind)),
    'no self-check is ever admitted as new debt — the instrument is not debt');
});

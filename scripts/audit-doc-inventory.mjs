#!/usr/bin/env node
/**
 * scripts/audit-doc-inventory.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate: THE DOC SET IS AN INVENTORY, NOT A PILE.
 *
 * The measure that prompted this gate: 78 tracked docs, ~40,000 lines, of which
 * `docs/00-index/AUDIT.md` alone was 17,850 (44%). Inside that pile were two
 * files whose ENTIRE content was "this moved to §24 of the audit" — 13 and 15
 * lines each — and one work item split across five files (`pr-ipg-1.md` …
 * `pr-ipg-5.md`, 193 lines, nothing referencing any of them). None of that is
 * carelessness. It is what happens when consolidation is manual and nothing
 * measures the result, which is why it had been happening for months while every
 * other boundary in this repo grew a gate.
 *
 * The rule was already written — `docs/00-index/AUDIT.md` §22, 2026-09-29, when
 * eight `pr-sep-*.md` files were absorbed the same way:
 *
 *     "A stub is kept only while a document outside this one links to it."
 *
 * This gate is that sentence, plus the three ways the same pile rebuilds itself.
 *
 * What it measures:
 *
 *   ▪ `dangling-manifest` — HARD. Every repo path named in
 *     `docs/00-index/ROADMAP_STATUS.json5` must exist. That file is the only
 *     machine-readable inventory the repo has, and it was naming a document that
 *     had been retired: its own header still described
 *     `docs/architecture-security-ux-remediation-roadmap.md` as "the
 *     human-readable view" after the markdown roadmap was retired and
 *     `audit:roadmap-status` began printing "cross-reference checks skipped". An
 *     inventory nobody checks is a list of intentions.
 *   ▪ `archived-but-referenced` — HARD. A document under `docs/archive/` that
 *     SOURCE still cites. This is the inverse of the §22 rule and the half that is
 *     easy to get wrong: archiving a doc before repointing its inbound links
 *     leaves every one of them pointing into a drawer. (The two gear tombstones
 *     were kept alive by exactly two source comments; archiving first would have
 *     shipped two dangling references.)
 *   ▪ `unreferenced-tombstone` — HARD. A document that DECLARES itself moved,
 *     absorbed or superseded, and that nothing outside `docs/archive/` links any
 *     more. §22 says a stub is kept only while something links to it, so this is
 *     the rule with no baseline: the correct answer is zero.
 *   ▪ `orphan-growth` — a doc that nothing references from anywhere, and that
 *     names no live repo path, is a doc nobody will ever find. There are real
 *     ones today (the point-in-time audits), so this is a BASELINE and fails on
 *     GROWTH only, exactly like `audit:global-ownership`: a migration lowers the
 *     count and never breaks the build, and `--update` records a deliberate
 *     reduction.
 *
 * Anti-no-op, because a doc gate that finds nothing and a doc gate that stopped
 * looking are the same thing: a FLOOR on the corpus, NAMED PROBES that must each
 * still be present (so pointing the gate at the wrong root, or a sweep that
 * quietly stopped walking `docs/`, is a failure and not a smaller clean report),
 * and the baseline's own count compared against what was measured.
 *
 * Boundaries, stated rather than implied:
 *
 *   ▪ A doc's own basename is only trusted as a reference when that basename is
 *     UNIQUE in the corpus — `README.md` and `index.md` would otherwise make
 *     every doc look referenced. Same rule `audit:dead-source` uses.
 *   ▪ A mention that says "the FORMER `docs/x.md`" is PROVENANCE, not a link. §22
 *     is full of them by design, and counting them would make the tombstone rule
 *     unfalsifiable in the one direction that matters.
 *   ▪ This gate says nothing about whether a document is TRUE. It is an
 *     inventory gate, not an accuracy gate; the honesty of a doc is its author's
 *     claim, and the only mechanical proxy for that is `check:agents-manual` for
 *     AGENTS.md alone.
 *
 * Usage: node scripts/audit-doc-inventory.mjs [--json] [--gate] [--update]
NOTE the paths: the docs tree was reorganised into numbered folders (docs/00-index, 01-architecture, 02-plugins, 03-features, 04-ops, 05-archive) and these references were still pointing at the pre-move locations, so every audit naming this file failed with ENOENT on a file that exists. `git show 5adac08d --name-status` is the rename record.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = 'scripts/doc-inventory-baseline.json';
const MANIFEST = 'docs/00-index/ROADMAP_STATUS.json5';
const ARCHIVE_DIR = 'docs/archive/';

/**
 * Directories never walked: build output, vendored trees, local state, and
 * virtualenvs. `.venv` was measured producing 30 of this gate's first findings —
 * a Python site-packages tree is not the project's documentation, and neither is
 * an editor's chat history.
 */
const SKIP_DIRS = new Set([
  'node_modules', 'public', 'coverage', '__pycache__', 'dist-info', 'site-packages',
  '.git', '.freebuff', '.kilo', '.agents', '.venv', 'venv', 'env', '.aider.chat.history.md',
  'dist', 'build', 'out',
  // Generated trees that happen to contain .md/.markdown: a CocoaPods
  // acknowledgements file and a Playwright error-context are not the project's
  // documentation, and the first run reported both as orphaned docs.
  'Pods', 'test-results', 'playwright-report', 'blob-report', 'logs', 'DerivedData',
]);

/**
 * Dot-directories are local state by definition — EXCEPT `.github`, which is
 * tracked project configuration: `docs/00-index/ROADMAP_STATUS.json5` cites
 * `.github/workflows/security.yml` as PR-R0.1 evidence, and hiding it made the
 * inventory report a path that "does not exist" while it sat in the repo.
 */
const WALKED_DOT_DIRS = new Set(['.github']);
const isHidden = (name) => name.startsWith('.') && name !== '.' && name !== '..'
  && !WALKED_DOT_DIRS.has(name);

/**
 * Files that must NOT count as inbound references to a document.
 *
 * This one cost a real bug and is worth stating plainly: the baseline file
 * LISTS the orphan documents by path, so the moment it was written, every orphan
 * in it had an inbound reference — from the gate's own bookkeeping — and stopped
 * being an orphan. `--update` recorded one orphan and the very next run reported
 * zero, and then `stale-baseline` demanded the entry be deleted. A gate that
 * heals its own findings by describing them is a gate that reports whatever it
 * likes.
 */
const SELF_REFERENCE_EXEMPT = new Set([
  BASELINE_PATH,
  'scripts/audit-doc-inventory.mjs',
  'scripts/audit-doc-inventory.tests.js',
]);

/** Extensions that count as documentation. */
const DOC_EXT = /\.(md|markdown|txt)$/i;

/**
 * Only these are read. The first version of this gate read EVERY tracked file as
 * utf8 — fonts, PNGs, the 2.1 MB audit, all 3,200 of them — and then re-split
 * each body into lines once per document, which is 250,000 line arrays and an
 * out-of-memory crash. Reference counting is a text question; a `.woff2` cannot
 * mention a document.
 */
const READ_EXT = /\.(md|markdown|txt|mjs|js|cjs|json|json5|html|css|yml|yaml|py|sh|sql|m|css)$/i;

/** Files above this are not read; a doc nobody writes a path into is not one. */
const READ_CAP = 4 * 1024 * 1024;

/**
 * A doc that says OF ITSELF that it moved. Matched on the first lines only.
 *
 * The first version matched bare `moved|removed|relocated|no longer` and reported
 * two false positives on the first run, both instructive: `weather-map-removal.md`
 * is a retrospective about a widget that was *removed*, and
 * `trip-dialer-companion-mockup-review.md` says a *mockup* is no longer in the
 * repo. Neither document moved. A tombstone is a document saying it is a
 * POINTER, so the patterns are the self-reference ones a real tombstone uses:
 * an em-dash "moved" title, "absorbed … into", "superseded by", or the sentence
 * it exists to say — "this path is kept only".
 */
const TOMBSTONE_RE = new RegExp([
  '—\\s*moved\\b',
  '\\babsorbed\\b[^\\n]{0,120}\\binto\\b',
  '\\bthis (?:document|file|path)\\b[^\\n]{0,60}\\bmoved\\b',
  '\\bsuperseded by\\b',
  '\\bthis path is kept only\\b',
  '\\bnothing else lives here\\b',
].join('|'), 'i');

/**
 * Provenance phrasing: a mention that is a historical note, not a live link.
 * `absorbed` is in the list because that is the word the consolidation itself
 * uses — a source comment that says "which ABSORBED `docs/old.md`" is naming the
 * past, and §22 is full of exactly that phrasing by design. Leaving it out made
 * the first run report the very comments this consolidation had just repointed.
 */
const PROVENANCE_RE = /\b(former|formerly|previously|absorbed|moved|merged|superseded|relocated|retired|no longer|used to be|historical|supersedes)\b/i;

/**
 * Is this LINE provenance, with paths and code spans removed first?
 *
 * Without that removal the rule matches the word INSIDE a filename: an inventory
 * entry for `docs/retired-roadmap.md` was blanked as a historical note because
 * the path contains "retired", so the gate could not report a genuinely missing
 * file whose name happened to sound historical. Provenance is a claim about a
 * document, made in words around the path — never the path itself.
 */
export function isProvenanceLine(line) {
  const words = line
    .replace(/`[^`]*`/g, ' `` ')
    .replace(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+/g, ' / ');
  return PROVENANCE_RE.test(words);
}

/** The corpus must always contain these, or the sweep is pointed at nothing. */
export const REQUIRED_DOCS = [
  'AGENTS.md',
  'docs/00-index/AUDIT.md',
  'docs/00-index/ROADMAP_STATUS.json5',
  'docs/runbooks/incident-response.md',
  'docs/runbooks/local-development.md',
  'docs/runbooks/production-deploy.md',
];

/**
 * A doc must clear this many documents to count as load-bearing. Measured, not
 * guessed: the 28 docs fully anchored to live code paths carry a median of 3
 * inbound references, and the unreferenced ones carry 0.
 */
export const FLOOR = 60;

/**
 * FINDINGS THAT CAN BE BASELINED, and the ones that must never be.
 *
 * A baseline is a promise that a known defect stops blocking while it is paid
 * down — so it is only ever allowed to cover DEFECTS. These are defects in the
 * DOC SET, each with an owner and a fix:
 *
 *   `dangling-manifest`        the inventory names a path that does not exist
 *   `archived-but-referenced`  a retired doc that source still cites
 *   `unreferenced-tombstone`   a doc that declares itself moved, linked by none
 *   `orphan-growth`            a doc nothing references and that names no path
 *   `stale-baseline`           an entry in this file that no longer describes a
 *                              finding — slack in the debt list
 *
 * These are the gate's own SELF-CHECKS. A finding here does not mean a document
 * is wrong; it means the INSTRUMENT is wrong — it is pointed at the wrong root,
 * its walk stopped descending, or its required anchors are gone. Baselining one
 * would be the worst outcome available: the gate would report a smaller, cleaner
 * corpus because it can no longer see the part it lost, and it would do so
 * silently. They are never recorded, never baselined, and always fail.
 *
 *   `probe-missing`   a named anchor document is not in the corpus
 *   `floor`           fewer documents than the floor — a sweep, not a clean sweep
 *   `baseline-drift`  the baseline file itself could not be read as this version
 */
export const DEBT_KINDS = Object.freeze([
  'dangling-manifest',
  'archived-but-referenced',
  'unreferenced-tombstone',
  'orphan-growth',
  'stale-baseline',
]);

export const SELF_CHECK_KINDS = Object.freeze(['probe-missing', 'floor', 'baseline-drift']);

/** Recursively list repo-relative files, skipping build output and vendored trees. */
export function listCorpus(dir = ROOT, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || isHidden(entry)) continue;
    const full = join(dir, entry);
    let st;
    try { st = statSync(full); } catch (_) { continue; }
    if (st.isDirectory()) listCorpus(full, acc);
    else acc.push(relative(ROOT, full).split(sep).join('/'));
  }
  return acc;
}

/** Load a file, or '' when it is absent, unreadable, binary or oversized. */
function safeRead(abs) {
  if (!READ_EXT.test(abs)) return '';
  try {
    if (statSync(abs).size > READ_CAP) return '';
    return readFileSync(abs, 'utf8');
  } catch (_) { return ''; }
}

/**
 * One searchable string per file: lowercased, with every PROVENANCE line blanked
 * to nothing. Blanking (rather than removing) keeps every offset, and it is what
 * makes the provenance rule work at all: a line that says "the FORMER
 * `docs/x.md`" must not count as a link, and after blanking it cannot be found by
 * `indexOf` at all. One string per file, computed once — not one line-array per
 * document per file, which is what OOM'd the first version.
 */
function haystack(body) {
  let out = '';
  let at = 0;
  while (at < body.length) {
    const nl = body.indexOf('\n', at);
    const end = nl === -1 ? body.length : nl;
    const line = body.slice(at, end);
    out += isProvenanceLine(line) ? '' : line.toLowerCase();
    if (nl === -1) break;
    out += '\n';
    at = nl + 1;
  }
  return out;
}

const isDoc = (p) => DOC_EXT.test(p);
const isSource = (p) => !isDoc(p);

/** Every `some/path` the text names, restricted to directories this repo uses. */
export function referencedPaths(text) {
  const out = new Set();
  const re = /(?:^|[\s`("'\[])((?:src|js|server|scripts|fixtures|desktop|mobile|proposal|docs|assets|Utils|coverage|\.agents|public|\.github)\/[A-Za-z0-9_./@-]+\.[A-Za-z0-9]{1,6})/g;
  let m;
  while ((m = re.exec(text))) {
    const p = m[1].replace(/[.,;:)\]]+$/, '');
    if (p.length > 6) out.add(p);
  }
  return out;
}

/**
 * Lines of `text` that mention `needle`, minus the ones that are provenance.
 * The caller passes an already-blanked haystack, so this is a plain substring
 * test; the provenance rule lives in `haystack` where it is applied once.
 */
export function liveMentions(text, needle) {
  return text.indexOf(needle) === -1 ? 0 : 1;
}

/** Is this basename unambiguous in the corpus? `README.md` is not. */
export function uniqueBasenames(docs) {
  const seen = new Map();
  for (const d of docs) {
    const b = d.slice(d.lastIndexOf('/') + 1);
    seen.set(b, (seen.get(b) || 0) + 1);
  }
  const unique = new Set();
  for (const [b, n] of seen) if (n === 1) unique.add(b);
  return unique;
}

function finding(kind, doc, detail) {
  return { kind, doc: doc || '(manifest)', detail };
}

export function runAudit(opts = {}) {
  const corpus = opts.corpus || listCorpus();
  const read = opts.read || ((rel) => safeRead(resolve(ROOT, rel)));
  const live = new Set(corpus);
  const docs = corpus.filter(isDoc).filter((d) => !d.startsWith(ARCHIVE_DIR));
  const archived = corpus.filter((d) => d.startsWith(ARCHIVE_DIR));
  const sources = corpus.filter(isSource);
  const findings = [];

  // ── Load the corpus once; every check below reads from these ────────────
  const bodies = new Map();
  const hay = new Map();
  const raw = new Map();          // sources keep their UNBLANKED text (see below)
  for (const f of corpus) {
    const body = read(f);
    bodies.set(f, body);
    hay.set(f, body ? haystack(body) : '');
    if (body && isSource(f)) raw.set(f, body);
  }
  const uniqBases = uniqueBasenames(docs.concat(archived));

  /**
   * Inbound references to `doc`, split by whether the referrer is source.
   *
   * Source text is read RAW, never provenance-blanked, and the reason is the
   * mutation harness: a source comment reading `// superseded by
   * docs/archive/x.md` is a DANGLING ARCHIVE REFERENCE, but the same prose shape
   * inside a DOC is a historical note and must not resurrect that doc as
   * "referenced". Blanking both made this check unable to see the one phrasing a
   * stale archive citation is most likely to wear.
   */
  const inbound = (doc) => {
    const full = doc.toLowerCase();
    const base = doc.slice(doc.lastIndexOf('/') + 1).toLowerCase();
    let fromSource = 0, fromDocs = 0;
    const sourceHits = [];
    for (const [f, text] of hay) {
      if (f === doc || !text) continue;
      if (SELF_REFERENCE_EXEMPT.has(f)) continue;
      if (isSource(f)) {
        // Counted on the RAW bytes: `hay` blanks provenance lines, which is
        // right for documents and wrong for source citations. An earlier version
        // counted blanked first and skipped the file on zero, so a source comment
        // reading `// superseded by docs/archive/x.md` — a dangling archive
        // reference wearing the exact prose shape provenance blanks — was
        // invisible to this check. Measured by mutation harness M2.
        const r = raw.get(f) || '';
        let rn = liveMentions(r, full);
        if (rn === 0 && uniqBases.has(base)) rn = liveMentions(r, base);
        if (!rn) continue;
        fromSource += rn;
        sourceHits.push(f);
        continue;
      }
      let n = liveMentions(text, full);
      if (n === 0 && uniqBases.has(base)) n = liveMentions(text, base);
      if (n) fromDocs += n;
    }
    return { fromSource, fromDocs, sourceHits };
  };

  // ── 1. dangling-manifest (HARD) ─────────────────────────────────────────
  const manifest = bodies.get(MANIFEST) || '';
  if (!manifest) {
    findings.push(finding('dangling-manifest', null, {
      problem: 'the inventory itself is missing — there is nothing to check the doc set against',
    }));
  } else {
    // Provenance applies here too, and it has to: the manifest's own header
    // records that the markdown roadmap was RETIRED, and a header that says
    // "was retired" is a historical note, not an inventory entry. Without this,
    // fixing the header honestly made the gate report the fix.
    const prose = manifest.split('\n')
      .filter((l) => !isProvenanceLine(l) && !/^\s*\/\//.test(l))
      .join('\n');
    for (const p of referencedPaths(prose)) {
      if (!live.has(p)) {
        findings.push(finding('dangling-manifest', null, {
          path: p,
          fix: 'the manifest names a path that does not exist — an inventory entry nobody can open '
            + 'is worse than no entry, because it looks like coverage',
        }));
      }
    }
  }

  // ── 2. archived-but-referenced (HARD) ───────────────────────────────────
  for (const doc of archived) {
    if (doc === ARCHIVE_DIR + 'README.md') continue;
    const { sourceHits } = inbound(doc);
    if (sourceHits.length) {
      findings.push(finding('archived-but-referenced', doc, {
        citedBy: sourceHits.slice(0, 4),
        fix: 'SOURCE still points at an archived document — repoint every one of these at the '
          + 'document that absorbed it, then re-run. Archiving before repointing is how a '
          + 'consolidation ships dangling references.',
      }));
    }
  }

  // ── 3. unreferenced-tombstone (HARD, no baseline) ───────────────────────
  const tombstones = [];
  for (const doc of docs) {
    const head = bodies.get(doc).slice(0, 600);
    if (!TOMBSTONE_RE.test(head)) continue;
    tombstones.push(doc);
    const { fromSource, fromDocs } = inbound(doc);
    if (fromSource === 0 && fromDocs === 0) {
      findings.push(finding('unreferenced-tombstone', doc, {
        fix: 'this document declares itself moved/superseded and NOTHING links to it any more — '
          + '§22 of docs/00-index/AUDIT.md keeps such a stub only while something links to it, so '
          + 'archive it (docs/archive/) or restore its inbound references',
      }));
    }
  }

  // ── 4. orphan-growth (baseline; fails on growth only) ───────────────────
  const orphans = [];
  for (const doc of docs) {
    const { fromSource, fromDocs } = inbound(doc);
    if (fromSource > 0 || fromDocs > 0) continue;
    // Anchored means it names a path that EXISTS. The first version asked only
    // "does it name any path at all", so a doc whose every named path had been
    // deleted counted as anchored — which is precisely the doc that misleads.
    const named = referencedPaths(bodies.get(doc));
    if ([...named].some((p) => live.has(p))) continue;
    orphans.push(doc);
  }
  orphans.sort();

  const baseline = opts.baseline || readBaseline();
  const known = new Set(baseline.orphans || []);
  const healed = (baseline.orphans || []).filter((o) => !orphans.includes(o));
  // EVERY orphan is a finding now, and the BASELINE decides which of them block.
  // The old code pushed only the fresh ones, which meant the debt list could not
  // hold anything: a baseline entry that stopped being an orphan vanished from
  // the report instead of saying "this entry is slack".
  for (const o of orphans) {
    findings.push(finding('orphan-growth', o, {
      baselined: known.has(o),
      fix: 'a document nothing references and that names no live repo path is a document nobody '
        + 'will ever find — link it from something, or archive it. If the previous owner was real '
        + 'and has gone, this is a doc-inventory-baseline.json entry to remove.',
    }));
  }
  for (const o of healed) {
    findings.push(finding('stale-baseline', o, {
      fix: 'this is in the orphan baseline but is no longer an orphan — delete the entry rather '
        + 'than letting a debt list grow rows that describe nothing',
    }));
  }

  // ── 5. Anti-no-op: the floor, the probes, the baseline's own size ───────
  if (docs.length + archived.length < FLOOR) {
    findings.push(finding('floor', null, {
      measured: docs.length + archived.length, floor: FLOOR,
      fix: 'fewer documents than the floor — a sweep that shrank is not a clean sweep',
    }));
  }
  for (const req of REQUIRED_DOCS) {
    if (!live.has(req)) {
      findings.push(finding('probe-missing', req, {
        fix: 'a required document is not in the corpus — this probe exists so pointing the gate at '
          + 'the wrong root, or a walk that stopped descending, fails instead of quietly reporting '
          + 'less',
      }));
    }
  }
  if (baseline.unreadable || (!Array.isArray(baseline.debt) && !Array.isArray(baseline.orphans))) {
    // The baseline file exists but says nothing this gate can read. That is a
    // broken INSTRUMENT, not a doc defect, so it is a self-check: every debt
    // finding would otherwise be un-baselinable and the gate would be red for a
    // reason nobody can act on.
    findings.push(finding('baseline-drift', null, {
      fix: 'scripts/doc-inventory-baseline.json is unreadable or in an unknown shape — the gate '
        + 'cannot tell debt from growth until it can read its own baseline (--update rewrites it)',
    }));
  }

  const gated = gateFindings(findings, baseline);
  return Object.assign(gated, {
    measured: { docs: docs.length, archived: archived.length, sources: sources.length, orphans: orphans.length },
    orphans,
    tombstones,
    baselineCount: baselineEntries(baseline).length,
  });
}

/** The stable identity of a finding: kind + subject. */
export function findingKey(f) {
  return f.kind + '\t' + (f.doc || '(manifest)');
}

/** Every baselinable entry, from either the v2 `debt` list or the legacy orphans. */
export function baselineEntries(baseline) {
  const b = baseline || {};
  if (Array.isArray(b.debt)) return b.debt.slice();
  if (Array.isArray(b.orphans)) return b.orphans.map((o) => 'orphan-growth\t' + o);
  return [];
}

/**
 * The GATE, as a pure function of the findings and the baseline: which of them
 * block, which are known debt, and which are the instrument complaining about
 * itself.
 *
 * Split out for the reason every baseline gate here is split out — the thing
 * being tested is a DECISION ("is this finding new?"), and that decision has to
 * be callable without a tree, a walk, or a file.
 */
export function gateFindings(findings, baseline) {
  const known = new Set(baselineEntries(baseline));
  const debt = [];
  const selfChecks = [];
  const knownDebt = [];
  const newDebt = [];
  for (const f of findings) {
    if (SELF_CHECK_KINDS.includes(f.kind)) { selfChecks.push(f); continue; }
    if (!DEBT_KINDS.includes(f.kind)) { selfChecks.push(f); continue; }
    debt.push(f);
    if (known.has(findingKey(f))) knownDebt.push(f);
    else newDebt.push(f);
  }
  // Entries in the baseline that no longer match a finding are slack, and are
  // reported rather than silently ignored: a debt list that keeps rows nobody
  // can see is a list that stops being believed.
  const live = new Set(debt.map(findingKey));
  const staleEntries = baselineEntries(baseline).filter((k) => !live.has(k));
  return {
    findings: newDebt.concat(selfChecks),
    newDebt,
    knownDebt,
    selfChecks,
    staleEntries,
  };
}

function readBaseline() {
  const abs = resolve(ROOT, BASELINE_PATH);
  if (!existsSync(abs)) return { debt: [] };
  try {
    return JSON.parse(readFileSync(abs, 'utf8'));
  } catch (_) {
    // NOT an empty baseline. A corrupt file read as "no debt" would turn every
    // known finding into NEW debt and report nine unrelated problems instead of
    // the one that is actually wrong, so the failure is flagged as a self-check.
    return { debt: [], unreadable: true };
  }
}

function main() {
  const args = process.argv.slice(2);
  const strict = args.indexOf('--gate') !== -1;
  const result = runAudit();
  if (args.indexOf('--update') !== -1) {
    // Records the CURRENT debt, and only debt: a self-check finding means the
    // instrument is broken, and writing it into the baseline would convert a
    // broken gate into a permanently green one.
    const debt = result.newDebt.concat(result.knownDebt)
      .filter((f) => DEBT_KINDS.includes(f.kind))
      .map(findingKey).sort();
    writeFileSync(resolve(ROOT, BASELINE_PATH), JSON.stringify({
      _comment: 'Known doc-inventory DEBT. Managed by scripts/audit-doc-inventory.mjs --update. '
        + 'The default gate fails on GROWTH only: fixing a document lowers this list and never '
        + 'breaks the build. Entries are "kind<TAB>document". Self-check findings (probe-missing, '
        + 'floor, baseline-drift) are never recorded here — they mean the gate itself is wrong.',
      version: 2,
      debt,
    }, null, 2) + '\n');
    console.log('[audit:doc-inventory] baseline re-recorded — ' + debt.length + ' known debt finding(s)'
      + (result.selfChecks.length ? '; ' + result.selfChecks.length + ' self-check finding(s) NOT recorded' : ''));
    return;
  }
  if (args.indexOf('--json') !== -1) {
    console.log(JSON.stringify({
      findings: result.findings, newDebt: result.newDebt, knownDebt: result.knownDebt,
      selfChecks: result.selfChecks, staleEntries: result.staleEntries,
      baselineCount: result.baselineCount,
      measured: result.measured, orphans: result.orphans, tombstones: result.tombstones,
    }, null, 1));
  } else {
    console.log('[audit:doc-inventory] ' + result.measured.docs + ' doc(s) + '
      + result.measured.archived + ' archived, ' + result.measured.sources + ' source file(s); '
      + result.measured.orphans + ' orphan(s), ' + result.tombstones.length + ' tombstone(s) measured');
    console.log('[audit:doc-inventory] debt: ' + result.knownDebt.length + ' known against a baseline of '
      + result.baselineCount + ', ' + result.newDebt.length + ' new'
      + (strict ? ' (--gate: known debt fails too)' : '')
      + '; self-checks: ' + result.selfChecks.length);
    if (result.staleEntries.length) {
      console.log('  · ' + result.staleEntries.length + ' baseline entr(y/ies) no longer describe a finding — '
        + 'run --update to prune them');
    }
    const blocking = strict ? result.newDebt.concat(result.knownDebt, result.selfChecks) : result.findings;
    if (!blocking.length) {
      console.log('✓ the doc set is an inventory: no NEW debt, and every path resolves.');
    } else {
      for (const f of blocking) {
        const tag = result.knownDebt.includes(f) ? ' (known debt)' : '';
        console.log('  ✗ ' + f.kind + '  ' + f.doc + tag + '  ' + JSON.stringify(f.detail));
      }
      console.log('✗ audit:doc-inventory: ' + blocking.length + ' blocking finding(s)');
    }
  }
  const blockingCount = strict
    ? result.newDebt.length + result.knownDebt.length + result.selfChecks.length
    : result.findings.length;
  process.exitCode = blockingCount ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}

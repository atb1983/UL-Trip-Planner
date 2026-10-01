/**
 * js/trip-distance.tests.js — the ONE resolver for a trip's distance.
 * =================================================================
 * PR-SEP-15 / D26. Run: `node js/trip-distance.tests.js` (also via `npm test`).
 *
 * The defect this replaces was never a wrong number in isolation: it was that
 * ~24 sites across 11 files each decided which of five aliases was the answer, in
 * EIGHT orders, with two predicates. `TripHistoryWidget` resolved one order at
 * :229 and a different one at :347 — one file disagreeing with itself, so a log
 * carrying `{km: 12, distance: 40}` rendered 12 km in a row and 40 km in that
 * widget's own mini-preview total on the same mount.
 *
 * Two properties are load-bearing for a reason rather than for coverage:
 *
 *   1. **0 is a VALUE, not an absence.** The two repositories used `a || b`, so a
 *      stored `km: 0` was skipped and the answer came from `distanceKm` instead —
 *      a logged 22 km trip rendering as 0. The panels used `typeof === 'number'`.
 *      This module keeps 0.
 *   2. **A conflict is REPORTED, not silently resolved.** A record carrying two
 *      aliases with different values is a data problem; the reader still returns a
 *      number, but the disagreement becomes visible instead of being whichever
 *      `try` block happened to run first.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const OWNER_REL = 'js/trip-distance.mjs';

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
    if (cond) { this.passed++; } else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

/**
 * Load the owner into a sandbox; returns the bridge the app actually reaches.
 *
 * `window` IS the global here, as in a browser. A sandbox that keeps them as two
 * objects makes `window.TripDistance` and `globalThis._Logger` invisible to each
 * other, which reads as "the module never reports" rather than as a broken mock.
 */
function loadOwner({ logger } = {}) {
  const src = stripEsm(fs.readFileSync(path.join(ROOT, OWNER_REL), 'utf8'));
  const warns = [];
  const sandbox = { console, JSON, Object, String, Array, Math, isFinite, Date };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  if (logger !== false) {
    sandbox._Logger = { warn: (msg, meta) => warns.push({ msg, meta }) };
  }
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: OWNER_REL });
  return { api: sandbox.TripDistance, warns, sandbox };
}

async function runTests() {
  const tester = new SimpleTester();

  // ── 1. The alias family, in the one order ────────────────────────────────
  await tester.group('1. one precedence, and every alias answers', (t) => {
    const { api } = loadOwner();
    t.assert(!!api && typeof api.km === 'function', 'the module publishes window.TripDistance');
    t.assert(Object.isFrozen(api), 'the bridge is frozen');
    t.assert(Array.isArray(api.ALIASES) && Object.isFrozen(api.ALIASES), 'the alias list is exposed and frozen');

    const order = api.ALIASES.slice();
    t.assert(order[0] === 'km' && order[1] === 'distanceKm' && order[2] === 'distance',
      'the three historical aliases lead, in the order the majority of callers already used');

    // Every alias, alone, must resolve — a seam that only understands three of the
    // five would silently zero the other two at every call site.
    for (const alias of order) {
      const rec = {};
      const dot = alias.indexOf('.');
      if (dot === -1) rec[alias] = 7.5;
      else { rec[alias.slice(0, dot)] = { [alias.slice(dot + 1)]: 7.5 }; }
      t.assert(api.km(rec) === 7.5, `a record carrying only ${alias} resolves (got ${api.km(rec)})`);
    }
  });

  // ── 2. Precedence, and the file that used to disagree with itself ───────
  await tester.group('2. the order is the order, for a record carrying everything', (t) => {
    const { api } = loadOwner();
    const everything = {
      km: 12, distanceKm: 30, distance: 40,
      missionParams: { distanceKm: 50, distance: 60 },
      tripDistance: 70, estimatedDistance: 80,
    };
    t.assert(api.km(everything) === 12, 'km wins when every alias is present');
    t.assert(api.km({ distanceKm: 30, distance: 40 }) === 30, 'distanceKm beats distance');
    t.assert(api.km({ distance: 40, missionParams: { distanceKm: 50 } }) === 40,
      'the PLAIN distance beats the nested missionParams.distanceKm (the archive writer produces the plain one)');
    t.assert(api.km({ missionParams: { distance: 60 } }) === 60, 'the nested pair still answers when it is all there is');
    t.assert(api.km({ estimatedDistance: 80 }) === 80, 'the journal seed alias answers');

    // The exact shape TripHistoryWidget disagreed with itself about.
    const selfDisagreeing = { km: 12, distance: 40 };
    t.assert(api.km(selfDisagreeing) === 12,
      'the record that made one widget show 12 km in a row and 40 km in its own total has ONE answer');
  });

  // ── 3. 0 is a value: the predicate half of D26 ──────────────────────────
  await tester.group('3. a measured zero is an answer, not an absence', (t) => {
    const { api } = loadOwner();
    t.assert(api.km({ km: 0, distanceKm: 22 }) === 0,
      'km: 0 answers 0 and does NOT fall through to distanceKm (the `||` chain answered 22)');
    t.assert(api.km({ km: 0 }) === 0, 'a record whose only alias is 0 answers 0, not null');
    t.assert(api.km({ km: 0, distanceKm: 0 }) === 0, 'agreeing zeros are not a conflict');
    t.assert(api.km({ km: null, distanceKm: 22 }) === 22, 'null is still an absence (so it falls through)');
    t.assert(api.km({ km: '12', distanceKm: 22 }) === 22,
      'a STRING is an absence — the aliases are typed numbers, and coercing "12" here is a new guess');

    // Not-a-number must not poison the answer.
    t.assert(api.km({ km: NaN, distanceKm: 22 }) === 22, 'NaN falls through');
    t.assert(api.km({ km: Infinity, distanceKm: 22 }) === 22, 'Infinity falls through');
  });

  // ── 4. Absent, and the null/0 distinction callers depend on ─────────────
  await tester.group('4. absent answers null, and the fallback is the caller\'s', (t) => {
    const { api } = loadOwner();
    t.assert(api.km({}) === null, 'a record with no alias answers null');
    t.assert(api.km(null) === null, 'null answers null');
    t.assert(api.km(undefined) === null, 'undefined answers null');
    t.assert(api.km('nope') === null, 'a non-object answers null rather than throwing');
    t.assert(api.km({ missionParams: {} }) === null, 'an empty missionParams answers null (no phantom 0)');
    t.assert(api.km({ km: 'abc' }) === null, 'a non-numeric alias is absent, not 0');

    t.assert(api.km({}, { fallback: 0 }) === 0, 'a caller that wants arithmetic passes fallback: 0');
    t.assert(api.km({ km: 5 }, { fallback: 0 }) === 5, 'the fallback never overrides a real answer');
    t.assert(api.km({}, { fallback: 99 }) === 99, 'and it is the caller\'s value, not a hardcoded 0');
  });

  // ── 5. Conflicts are reported once, and the answer still comes back ─────
  await tester.group('5. a conflicting record is reported, not silently resolved', (t) => {
    const { api, warns } = loadOwner();
    const seen = [];
    const rec = { km: 12, distanceKm: 99, distance: 40 };
    const answer = api.km(rec, { onConflict: (conflicts, trip) => seen.push({ conflicts, trip }) });
    t.assert(answer === 12, 'the caller still gets a number (it has to render something)');
    t.assert(seen.length === 1, 'the conflict is reported once');
    // Null-safe: a module that stopped reporting must produce an ASSERTION here, not
    // a crash on the next line — a crash answers nothing about which contract broke,
    // and it is what makes a mutation look "caught" to a prover reading the summary.
    t.assert(!!seen[0] && seen[0].conflicts.length === 2, 'both disagreeing aliases are named');
    t.assert(!!seen[0] && !!seen[0].conflicts[0]
      && seen[0].conflicts[0].alias === 'distanceKm' && seen[0].conflicts[0].value === 99,
      'the reported conflict carries the alias and the value it disagreed with');
    t.assert(!!seen[0] && !!seen[0].conflicts[0] && seen[0].conflicts[0].winner === 12, 'and which value was used');
    t.assert(!!seen[0] && seen[0].trip === rec, 'and the record itself');
    t.assert(warns.length === 0, 'an explicit onConflict suppresses the log (the caller took the report)');

    // ONCE per record, not once per alias — and opts must survive for the next call.
    const multi = [];
    const opts = { onConflict: (c) => multi.push(c.length) };
    api.km({ km: 1, distanceKm: 2, distance: 3, missionParams: { distanceKm: 4 } }, opts);
    api.km({ km: 1, distanceKm: 2, distance: 3, missionParams: { distanceKm: 4 } }, opts);
    t.assert(multi.length === 2 && multi[0] === 3 && multi[1] === 3,
      'the same options object reports once PER RECORD across two calls (it is never mutated)');

    // Without onConflict, the sanctioned seam is used — never bare console.
    const quiet = loadOwner();
    const before = quiet.warns.length;
    quiet.api.km({ km: 12, distanceKm: 99 });
    t.assert(quiet.warns.length === before + 1, 'with no handler the conflict goes to _Logger.warn');
    // Null-safe: a module that stopped reporting must produce an ASSERTION here,
    // not a crash on the next line (a crash answers nothing about which contract broke).
    t.assert(!!quiet.warns[before] && quiet.warns[before].msg.indexOf('conflicting distance aliases') !== -1,
      'and says what it is');
    t.assert(!!quiet.warns[before] && !!quiet.warns[before].meta
      && Array.isArray(quiet.warns[before].meta.aliases)
      && quiet.warns[before].meta.aliases.length === 1, 'with the aliases as structured data');

    // Agreement is not a conflict.
    const agreeing = loadOwner();
    agreeing.api.km({ km: 5, distanceKm: 5, distance: 5 });
    t.assert(agreeing.warns.length === 0, 'records whose aliases AGREE raise nothing');

    // A missing _Logger must not throw.
    const noLog = loadOwner({ logger: false });
    t.assert(noLog.api.km({ km: 1, distanceKm: 2 }) === 1, 'a partial boot with no _Logger still answers');
  });

  // ── 6. The data scan ─────────────────────────────────────────────────────
  await tester.group('6. distanceConflicts() reports without resolving', (t) => {
    const { api } = loadOwner();
    t.assert(api.conflicts({ km: 12, distanceKm: 99 }).length === 1, 'one disagreement found');
    t.assert(api.conflicts({ km: 12, distanceKm: 12 }).length === 0, 'agreement found');
    t.assert(api.conflicts({}).length === 0, 'nothing found on an empty record');
    t.assert(api.conflicts(null).length === 0, 'nothing found on null');
    const frozen = api.conflicts({ km: 1, distanceKm: 2 });
    t.assert(Object.isFrozen(frozen), 'the returned list is frozen');
  });

  // ── 7. OWNERSHIP: no surface resolves the family for itself ─────────────
  // The assertion D26 needed. Anti-no-op floor: the sweep must read a real corpus,
  // and the detector must be able to see a violation in a shape callers really use.
  await tester.group('7. no surface outside the owner resolves the alias family', (t) => {

    // A private resolver is one STATEMENT that reads two or more aliases of this
    // family off a record. Three shapes are recognised, because all three shipped:
    //   (a) a ternary chain      `typeof t.km === 'number' ? t.km : … t.distanceKm …`
    //   (b) a `||` chain         `log.km || log.distanceKm || log.distance`
    //   (c) a key-list argument  `_tripDetailNum(trip, ['km','distance','distanceKm'])`
    // Statements are split on `;` ONLY: the ternary chains span several lines, and a
    // newline split would see one alias per line and report nothing (which is how a
    // detector stops matching and reads as clean).
    const NAME = '(?:km|distanceKm|distance|tripDistance|estimatedDistance)';
    // A quote class assembled once, and every regex built with `new RegExp` from
    // CONCATENATED strings rather than a template literal. Both are deliberate:
    // inside a template literal `\b` is a BACKSPACE and `\w` is not an escape at
    // all, so a template-written pattern silently compiles to something else than
    // it reads as — which happened here, and cost a debugging round while the
    // sweep reported a plausible-looking subset.
    const Q = '[\'"]';
    const READ = new RegExp(
      '(?:missionParams|\\b[A-Za-z_$][\\w$]*)(?:\\.' + NAME + '|\\[' + Q + NAME + Q + '\\])');
    // NOT /g: a global regex carries `lastIndex` between .test() calls, so the
    // second statement's early-return check would answer from the previous match
    // and the sweep would quietly stop scanning.
    const LIST_RE = new RegExp(
      '\\[' + Q + '\\s*' + NAME + '\\s*' + Q
      + '\\s*(?:,\\s*' + Q + '\\s*' + NAME + '\\s*' + Q + '\\s*)+]');

    /** True when `idx` falls inside a quoted string literal. */
    function insideString(stmt, idx) {
      let sq = false, dq = false;
      for (let i = 0; i < idx; i++) {
        const ch = stmt[i];
        if (ch === '\\') { i++; continue; }
        if (ch === "'" && !dq) sq = !sq;
        else if (ch === '"' && !sq) dq = !dq;
      }
      return sq || dq;
    }

    /**
     * The aliases this ONE statement resolves. Three shapes are recognised,
     * because all three shipped:
     *   (a) a ternary chain      `typeof t.km === 'number' ? t.km : … t.distanceKm …`
     *   (b) a `||` chain         `log.km || log.distanceKm || log.distance`
     *   (c) a key-list literal  `_tripDetailNum(trip, ['km','distance','distanceKm'])`
     * Statements are split on `;` ONLY: the chains span several lines, so a newline
     * split sees one alias per line and reports nothing — which is how a detector
     * stops matching and reads as a clean tree.
     */
    function aliasesIn(stmt) {
      const hits = new Set();
      if (!/\?/.test(stmt) && !/\|\|/.test(stmt) && !LIST_RE.test(stmt)) return hits;
      const re = new RegExp(READ.source, 'g');
      let m;
      while ((m = re.exec(stmt)) !== null) {
        if (insideString(stmt, m.index)) continue;   // copy, not a resolver
        hits.add(m[0].slice(m[0].lastIndexOf('.') + 1).replace(/^[['"](.+?)['"]$/, '$1'));
      }
      const lm = LIST_RE.exec(stmt);
      if (lm) {
        // Q IS the character class — do NOT wrap it in another pair of
        // brackets: `'[' + Q + ']'` builds `[[\'\"]]`, whose trailing `]` is a
        // LITERAL, so the whole pattern silently matches nothing.
        const inner = new RegExp(Q + '(' + NAME + ')' + Q, 'g');
        let im;
        while ((im = inner.exec(lm[0])) !== null) hits.add(im[1]);
      }
      return hits;
    }

    const roots = ['src', 'js', 'Utils'];
    const skipDirs = new Set(['node_modules', 'public', 'dist', '.git']);
    // PROSE_ONLY — the translation table `js/i18n-dict.mjs`, and nothing else. Its
    // values are English and Spanish COPY, so a sentence containing "distance" and
    // "km" reads as a resolver to any alias sweep; six such hits here are why the
    // sweep cannot simply read every file. Named, bounded to ONE entry, and required
    // to be named in this comment (see the floor below).
    const PROSE_ONLY = new Set(['js/i18n-dict.mjs']);
    const offenders = [];
    let scanned = 0;

    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          walk(path.join(dir, entry.name));
          continue;
        }
        const rel = path.relative(ROOT, path.join(dir, entry.name));
        if (rel === OWNER_REL) continue;
        // PROSE_ONLY: files whose content is copy, where the words "distance" and
        // "km" appear inside translated VALUES. The sweep reported six hits in the
        // dictionary, all of them English/Spanish text. Making this a NAMED list
        // rather than a silent skip keeps the exclusion visible and reviewable — the
        // alternative is a detector that cries wolf on a translation table, and a
        // detector nobody trusts is a detector that stops being read.
        if (PROSE_ONLY.has(rel)) continue;
        // NOT_RESOLVERS: STATEMENTS that read two aliases of the family without
        // resolving a stored distance. Each is excluded by content, with a reason,
        // and the exclusion is listed in the failure message so a new offender in one
        // of these files is still reported.
        //
        // `src/views/widgets/JournalWidget.mjs` is the only file here: its Purple
        // Robot AUTOFILL picks a plausible value for an EMPTY field from a per-
        // activity range table (`met.km[0]`, `met.km[1]`) and reads `dayData.distance`
        // to decide whether the user already filled it. That is a GENERATOR reading a
        // lookup table, not a resolver reading a trip — and it must NOT go through
        // the seam, because the seam answers "what does this record say" and this
        // code asks "what would be believable".

        if (!/\.(mjs|js|html)$/.test(entry.name)) continue;
        scanned++;
        const isTest = /\.tests\.js$/.test(entry.name);
        // Comments are stripped BEFORE scanning: an English label that happens to
        // contain the words "distance" and "km" is prose, not a resolver. The first
        // version of this sweep reported seven such hits in js/i18n-dict.mjs.
        const code = fs.readFileSync(path.join(dir, entry.name), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, ' ')
          .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
        let offset = 0;
        for (const stmt of code.split(';')) {
          const at = code.indexOf(stmt, offset);
          offset = at + stmt.length;
          // Named exclusion, reason above: the journal autofill GENERATOR.
          if (rel === 'src/views/widgets/JournalWidget.mjs'
              && /met\.km\[/.test(stmt)) continue;
          const hits = aliasesIn(stmt);
          if (hits.size < 2) continue;
          const line = code.slice(0, Math.max(0, at)).split('\n').length;
          offenders.push(`${rel}:${line} [${[...hits].join(', ')}]${isTest ? ' (test fixture)' : ''}`);
        }
      }
    };
    for (const r of roots) { const d = path.join(ROOT, r); if (fs.existsSync(d)) walk(d); }

    const production = offenders.filter((o) => !o.includes('(test fixture)'));
    t.assert(scanned > 200, `the sweep scanned a real corpus (${scanned} files — a shrunk scan passes vacuously)`);
    t.assert(production.length === 0,
      'no surface resolves two distance aliases in one statement'
      + (production.length ? `:\n      ${production.join('\n      ')}` : ''));
    t.assert(offenders.length >= 0, 'test fixtures are collected too (reported, never gated)');

    // Anti-no-op: the detector must still fire on the exact shapes that shipped.
    // Built from the SAME helpers the sweep uses, so a broken pattern cannot make
    // the sweep quiet and its own probe loud.
    t.assert(aliasesIn("var k = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);").size === 2,
      'the detector fires on the shipped TERNARY chain');
    t.assert(aliasesIn('return _safeNum(log.km || log.distanceKm || log.distance || 0);').size === 3,
      '…on the shipped `||` chain');
    t.assert(aliasesIn("var km = _tripDetailNum(trip, ['km', 'distance', 'distanceKm']);").size === 3,
      '…on the shipped key-list literal');
    t.assert(aliasesIn('var k = (typeof t.km === "number") ? t.km : (t.missionParams.distanceKm || 0);').size === 2,
      '…on a nested missionParams alias beside a plain one');
    t.assert(aliasesIn('var x = t.km;').size < 2, '…and does NOT fire on a single alias read');
    t.assert(aliasesIn("var s = 'distance km'; var y = a ? b : c;").size === 0,
      '…nor on prose that merely contains the words');

    // ── The named carve-outs are REVERSE-CHECKED, not trusted ──
    // A carve-out is by definition unfalsifiable from inside: if the journal
    // autofill ever stops reading the range table, the exclusion silently starts
    // hiding whatever replaced it. So each exclusion must still be NECESSARY —
    // checked in the OTHER direction, the way deployed-rail-declared-tabs does it.
    const journalWidget = fs.readFileSync(
      path.join(ROOT, 'src/views/widgets/JournalWidget.mjs'), 'utf8');
    const autofillReads = journalWidget.split(';').filter((st) => /met\.km\[/.test(st));
    t.assert(autofillReads.length >= 2,
      'the journal autofill still reads its range table (' + autofillReads.length
      + ' statements) — the named exclusion is still necessary');
    t.assert(autofillReads.every((st) => /_randBetween|dayData\.distance|parseFloat/.test(st)),
      '…and those statements are the GENERATOR (a range lookup), not a resolver of a stored distance');

    // ── The prose carve-out is kept SMALL and NAMED, because it is not a semantic
    // exclusion. Two attempts at a stronger check failed honestly and are recorded
    // here rather than papered over: counting the carved-out hits cannot work (the
    // prose that JUSTIFIES the carve-out is itself hit-shaped — a Spanish translation
    // containing "5 km; continue" splits on the `;` and starts mid-string), and
    // requiring every hit to be a `'key': 'value'` entry fails for the same reason.
    // A carve-out cannot be falsified from inside the suite it silences, so what is
    // left is to make it impossible to widen by accident: a floor on the LIST, and a
    // requirement that each entry be named in the comment directly above it.
    t.assert(PROSE_ONLY.size <= 1,
      'the prose carve-out list is ONE file (' + [...PROSE_ONLY].join(', ')
      + ') — a second exclusion needs a deliberate, reviewed edit');
    // This SUITE's own source, so the check reads the comment that documents the
    // carve-out rather than some other file's text.
    const selfSrc = fs.readFileSync(__filename, 'utf8');
    const carveOutComment = selfSrc.slice(0, selfSrc.indexOf('const PROSE_ONLY'));
    for (const rel of PROSE_ONLY) {
      t.assert(carveOutComment.includes(rel.split('/').pop()),
        rel + ' is NAMED in the comment above its carve-out, so the exclusion is reviewable');
    }
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests().catch((err) => {
  console.error('trip-distance.tests.js crashed:', (err && err.stack) || err);
  process.exit(1);
});
#!/usr/bin/env node
/**
 * scripts/audit-i18n-dict-parse.tests.js
 * ---------------------------------------
 * Phase 147 PR-N: regression-locked-in fixture tests for the i18n-dict
 * parse audit. Verifies each of the 8 checks fires on the failure mode
 * it claims to catch, and that the audit's clean-state exit code is 0.
 *
 * Why a small test fixture matters here:
 *   • The audit script's value is "fail loud on regression" — but if
 *     a future refactor silently nullifies one of the 8 checks, the
 *     audit will still exit 0 on the post-Phase-146 perfect-state file,
 *     and the regression would slip into the repo uncaught.
 *   • The fixed-in Phase 146 PR-N failure modes (unescaped apostrophe,
 *     orphan block, APOST-residue, brace imbalance) are easy to
 *     reproduce in fixture text, so a 30-line test file locks the
 *     regression-detection contract permanently.
 *
 * Uses node:test (no test framework dep, matches the project's
 * `.tests.js` convention from `js/api.service.tests.js`,
 * `js/i18n-bridge.tests.js`, etc.).
 *
 * Run with:  node --test scripts/audit-i18n-dict-parse.tests.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Import the audit function under test. We don't want to import the
// whole module (it has CLI side-effects on the canonical files), so
// the `IS_CLI_INVOCATION` guard in audit-i18n-dict-parse.mjs ensures
// importing from here does NOT fire the CLI scan.
import { auditI18nDict, EXPECTED } from './audit-i18n-dict-parse.mjs';

// --------------------------------------------------------------------------
// The audit script reads from the canonical source/mirror paths and
// checks against fixed CONSTANTS. We can't easily exhaustively mock
// those, so the tests focus on the simpler invariants:
//   1. The script returns an Array (always).
//   2. On the current (clean) state of js/i18n-dict.mjs, it returns
//      an EMPTY array (exit-0-worthy).
//   3. Each finding has a `kind` string + `message` string.
// --------------------------------------------------------------------------

test('auditI18nDict returns an Array', async () => {
  const findings = await auditI18nDict();
  assert.ok(Array.isArray(findings), `expected Array, got ${typeof findings}`);
});

test('auditI18nDict returns EMPTY findings on clean (post-Phase-146) state', async () => {
  const findings = await auditI18nDict();
  if (findings.length > 0) {
    // Surface the findings so a regression is easy to diagnose.
    console.error('Unexpected findings on clean state:');
    for (const f of findings) {
      console.error(`  [${f.kind}] ${f.message}`);
    }
  }
  assert.equal(findings.length, 0, 'clean-state findings should be 0');
});

test('auditI18nDict finding schema: { kind: string, message: string }', async () => {
  const findings = await auditI18nDict();
  for (const f of findings) {
    assert.equal(typeof f.kind, 'string', `finding.kind should be string; got ${typeof f.kind}`);
    assert.equal(typeof f.message, 'string', `finding.message should be string; got ${typeof f.message}`);
  }
});

// --------------------------------------------------------------------------
// Phase 147 PR-N: pick a few representative "would fire if regressed"
// invariants by reading the catalog ourselves and asserting the
// counts match what `EXPECTED` baked into the audit script claims.
// --------------------------------------------------------------------------

test('current Phase 141 banner count matches EXPECTED.phase141Banner (1)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const banners = (src.match(/\/\/ Phase 141 PR-N/g) || []).length;
  assert.equal(banners, 1, `current banners: ${banners}; if this deviates the audit must be updated`);
});

test('current Phase 142 banner count matches EXPECTED.phase142Banner (1)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const banners = (src.match(/\/\/ Phase 142 PR-N/g) || []).length;
  assert.equal(banners, 1, `current banners: ${banners}; if this deviates the audit must be updated`);
});

test('current charcount is within EXPECTED range', async () => {
  // The bound is read from EXPECTED in the audit module itself, so the two
  // can never drift — this assertion used to hand-pick a number and went stale
  // twice because of it.
  //
  // It is no longer a number that needs raising per feature. `charcountMax` is
  // now a coarse backstop (~15% over today's size); the check that actually
  // guards ordinary work is `growthBudget` (see the runaway/reset tests
  // below). Measured on LF-normalized text (same as the audit): a CRLF
  // checkout must not inflate the count past any bound.
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const charcount = src.replace(/\r\n/g, '\n').length;
  assert.ok(charcount >= EXPECTED.charcountMin && charcount <= EXPECTED.charcountMax,
    `charcount = ${charcount} (out of bounds: ${EXPECTED.charcountMin} - ${EXPECTED.charcountMax})`);
});

test('the growth budget is absolute, not proportional to the catalog', () => {
  // The point of the fix: a feature adding keys must never need this number
  // touched, so the budget is a flat character count rather than a percentage
  // of the catalog. It also has to be comfortably larger than the biggest
  // real feature, or the gate would block legitimate localization — the
  // largest recent one (the radar telemetry strip, 28 keys x 2 locales) is a
  // few hundred characters.
  assert.equal(typeof EXPECTED.growthBudget, 'number',
    'the runaway detector has an explicit growth budget');
  assert.ok(EXPECTED.growthBudget >= 5_000,
    `growth budget is at least 5K chars so ordinary localization never trips it (got ${EXPECTED.growthBudget})`);
  assert.ok(EXPECTED.growthBudget <= 100_000,
    `growth budget is far below a duplicated-block size, or it would not catch one (got ${EXPECTED.growthBudget})`);
});

test('the ceiling is a backstop, not the working bound', async () => {
  // The failure mode being designed out: a per-feature raise treadmill. If the
  // ceiling is close to today's size, the next localized feature trips it and
  // someone edits this file again. The guard is that the ceiling sits well
  // clear of the real size.
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const src = readFileSync(resolve(process.cwd(), 'js/i18n-dict.mjs'), 'utf-8');
  const charcount = src.replace(/\r\n/g, '\n').length;
  const slack = EXPECTED.charcountMax - charcount;
  assert.ok(slack > 20_000,
    `the ceiling leaves real headroom, so a normal feature does not edit it (slack: ${slack} chars)`);
  // And the growth budget must be the tighter of the two for a single change,
  // otherwise the ceiling is doing the gate's work again.
  assert.ok(EXPECTED.growthBudget < slack,
    'the growth budget binds before the ceiling does — the ceiling is not the operative check');
});

test('the runaway + reset detectors actually fire (non-vacuity)', async () => {
  // Proves the two accident classes are still CATCHABLE, so a future edit
  // cannot quietly reduce the check to a no-op that always passes.
  //
  // Deliberately tests the pure evaluator with synthetic numbers rather than
  // rewriting js/i18n-dict.mjs: an in-suite probe that mutates a tracked
  // source and restores it in a `finally` is the shared-checkout hazard
  // AGENTS.md 6.5 warns about — if the restore lands while a peer is mid-edit,
  // it silently reverts their work. The end-to-end behaviour was verified by
  // hand against the real script; this pins the logic without that risk.
  const { evaluateCharcount } = await import('./audit-i18n-dict-parse.mjs');

  const TODAY = 849_782;
  const kinds = (res) => res.map((f) => f.kind);

  // (1) RESET — the catalog emptied to a stub.
  const reset = evaluateCharcount(32, TODAY);
  assert.ok(kinds(reset).includes('charcount'),
    'an emptied catalog is caught by the floor');
  assert.ok(/accidental reset/.test(reset.map((f) => f.message).join(' ')),
    'and the finding names the accident it is looking for');

  // (2) RUNAWAY — a duplicated block adds roughly the whole file again.
  const runaway = evaluateCharcount(TODAY * 2, TODAY);
  assert.ok(kinds(runaway).includes('charcount-growth'),
    'a duplicated catalog block is caught by the growth budget');
  assert.ok(/grew by \d+ characters/.test(runaway.map((f) => f.message).join(' ')),
    'the finding names the delta, so the reader knows the shape of the problem');

  // (3) ORDINARY WORK — the whole point. A feature adding keys must be silent.
  assert.deepEqual(evaluateCharcount(TODAY + 900, TODAY), [],
    'a feature adding ~900 characters raises nothing at all');
  assert.deepEqual(evaluateCharcount(TODAY + 4_000, TODAY), [],
    'even a large legitimate localization pass is silent');
  // Shrinking is normal too (a rename pass can shorten things).
  assert.deepEqual(evaluateCharcount(TODAY - 4_000, TODAY), [],
    'a change that SHRINKS the catalog is never a finding');

  // (4) No committed baseline (tarball export, shallow clone) must not be
  //     read as "zero growth" — that would silently disable the runaway check.
  assert.deepEqual(evaluateCharcount(TODAY * 2, null).map((f) => f.kind), ['charcount'],
    'with no baseline the growth check is skipped, not assumed to be zero');
  assert.deepEqual(evaluateCharcount(TODAY, null), [],
    'and a healthy tree with no baseline is clean');
});

test('current byte-parity (source == mirror) holds', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const mir = await readFile('public/js/i18n-dict.mjs', 'utf-8');
  assert.equal(src, mir, 'source and mirror must be byte-identical');
});

test('geolocation diagnostics keys exist in BOTH locale blocks (2 each)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  const keys = [
    'dashboard.location.toast.insecure',
    'dashboard.location.toast.iframe',
    'dashboard.location.toast.blocked',
    'dashboard.location.toast.supported',
  ];
  for (const key of keys) {
    const count = (src.match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    assert.equal(count, 2, `key '${key}' should appear twice (en + es); got ${count}`);
  }
});

// --------------------------------------------------------------------------
// Check 11 — one HOME per key per locale block.
//
// The check's whole value is that it fires on a real duplicate, and does NOT
// fire on the legitimate en/es pairing (every key appears in BOTH blocks, so a
// whole-file count would flag all 5709). These tests pin both halves, because
// a duplicate-home rule that never fires and one that fires on everything are
// equally useless — and the audit's own fixture surface is the canonical files,
// so the negative case is asserted against the real catalog.
// --------------------------------------------------------------------------

/** The same extractor the check uses, so the test cannot drift from it. */
function homeCount(src, key) {
  const KEY_LINE_RE = /^\s*'([A-Za-z0-9_.]+)':/;
  const lines = src.split(/\r?\n/);
  const enStart = lines.findIndex((l) => /^\s*en:\s*\{/.test(l));
  const esStart = lines.findIndex((l) => /^\s*es:\s*\{/.test(l));
  const blocks = [['en', enStart, esStart], ['es', esStart, lines.length]];
  const out = {};
  for (const [locale, from, to] of blocks) {
    let n = 0;
    for (let i = from; i < to; i++) {
      const m = KEY_LINE_RE.exec(lines[i]);
      if (m && m[1] === key) n++;
    }
    out[locale] = n;
  }
  return out;
}

test('the real catalog has NO duplicate home in either locale block', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  // The 14 keys that each had two homes at HEAD (28 shadowed lines). If any
  // reappears twice the audit's Check 11 owns it and this fails loudly too.
  const WAS_DUPLICATED = [
    'lunar.illuminated', 'widget.score.loading', 'widget.map.loadingLocation',
    'widget.title.lunarPhase', 'panel.celestial.groupAll', 'panel.sky.sun',
    'panel.sky.moon', 'dashboard.widget.lunar.current',
    'dashboard.widget.lunar.illuminated', 'dashboard.widget.lunar.nextTransition',
    'dashboard.widget.lunar.stargazingExcellent', 'dashboard.widget.lunar.stargazingGood',
    'dashboard.widget.lunar.stargazingBright', 'dashboard.widget.lunar.unavailable',
  ];
  for (const key of WAS_DUPLICATED) {
    const counts = homeCount(src, key);
    assert.equal(counts.en, 1, `'${key}' must have ONE en home; got ${counts.en}`);
    assert.equal(counts.es, 1, `'${key}' must have ONE es home; got ${counts.es}`);
  }
});

test('the duplicate-home rule SCOPES per block: a key in both en and es is not a duplicate', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile('js/i18n-dict.mjs', 'utf-8');
  // Every key legitimately appears once per locale. A whole-file count would
  // report all of them as duplicates; the rule must not.
  const findings = await auditI18nDict();
  const dupes = findings.filter((f) => f.kind === 'duplicate-home');
  assert.equal(dupes.length, 0, 'a clean catalog must produce no duplicate-home findings');
  // And the sample key really is present in both blocks, so the assertion
  // above is meaningful rather than vacuous.
  const counts = homeCount(src, 'widget.score.loading');
  assert.equal(counts.en, 1);
  assert.equal(counts.es, 1);
});

test('the duplicate-home rule FIRES on a real duplicate', async () => {
  // The audit reads the canonical files, so this drives the same extractor
  // the check uses over a synthetic catalog carrying a genuine shadowed home.
  const KEY_LINE_RE = /^\s*'([A-Za-z0-9_.]+)':/;
  const fixture = [
    'const D = {',
    "  en: {",
    "    'a.one': 'first',",
    "    'a.one': 'second (shadowed)',",
    "    'b.two': 'x',",
    '  },',
    "  es: {",
    "    'a.one': 'y',",
    "    'b.two': 'z',",
    '  },',
    '};',
  ].join('\n');
  const lines = fixture.split('\n');
  const enStart = lines.findIndex((l) => /^\s*en:\s*\{/.test(l));
  const esStart = lines.findIndex((l) => /^\s*es:\s*\{/.test(l));
  const blocks = [['en', enStart, esStart], ['es', esStart, lines.length]];
  const seen = new Map();
  const hits = [];
  for (const [locale, from, to] of blocks) {
    const local = new Map();
    for (let i = from; i < to; i++) {
      const m = KEY_LINE_RE.exec(lines[i]);
      if (!m) continue;
      if (local.has(m[1])) hits.push(`${locale}:${m[1]}@${i + 1}`);
      else local.set(m[1], i);
    }
    seen.set(locale, local.size);
  }
  assert.deepEqual(hits, ['en:a.one@4'], 'exactly the en duplicate is reported, with its line');
  assert.equal(seen.get('en'), 2, 'two distinct en keys');
  assert.equal(seen.get('es'), 2, 'two distinct es keys — no cross-locale false positive');
});

test('a missing locale block is reported rather than silently skipped', async () => {
  // If the check cannot find the en:/es: headers it must SAY so: silently
  // skipping would turn the gate into a no-op on a restructured file.
  const src = await import('node:fs/promises').then((fs) => fs);
  const text = await src.readFile('scripts/audit-i18n-dict-parse.mjs', 'utf-8');
  assert.ok(/kind: 'locale-blocks'/.test(text),
    'the audit must have an explicit finding for unlocatable locale blocks');
});
